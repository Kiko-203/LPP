// Initialisation du moteur audio basse latence
const AudioContext = window.AudioContext || window.webkitAudioContext;
let audioCtx = new AudioContext();
let audioBuffers = {}; // Stocke les sons décodés en RAM
let currentSource = null;
let timerInterval = null;

// Enregistrement du Service Worker
if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').then(() => {
        updateCacheStorageDisplay();
    });
}

// 1. VÉRIFIER L'ESPACE UTILISÉ PAR LE CACHE
async function updateCacheStorageDisplay() {
    const cacheEl = document.getElementById('cache-size');
    if ('storage' in navigator && 'estimate' in navigator.storage) {
        const estimate = await navigator.storage.estimate();
        const usedMB = (estimate.usage / (1024 * 1024)).toFixed(2);
        cacheEl.textContent = `Cache : ${usedMB} Mo utilisés`;
    } else {
        cacheEl.textContent = `Cache : non supporté`;
    }
}

// 2. FORCER LA MISE À JOUR
document.getElementById('btn-force-update').addEventListener('click', async () => {
    const btn = document.getElementById('btn-force-update');
    btn.textContent = "Mise à jour...";
    
    // Supprime tous les caches existants
    const cacheNames = await caches.keys();
    await Promise.all(cacheNames.map(name => caches.delete(name)));
    
    // Désinscrit le Service Worker et recharge la page depuis le réseau
    if ('serviceWorker' in navigator) {
        const registrations = await navigator.serviceWorker.getRegistrations();
        await Promise.all(registrations.map(reg => reg.unregister()));
    }
    window.location.reload(true);
});

// 3. AFFICHAGE DE LA LISTE DES CHANSONS
const songListEl = document.getElementById('song-list');
APP_CONFIG.songs.forEach(song => {
    const div = document.createElement('div');
    div.className = 'song-item';
    div.textContent = song.title;
    div.addEventListener('click', () => openSong(song));
    songListEl.appendChild(div);
});

// Navigation Retour
document.getElementById('btn-back').addEventListener('click', () => {
    stopAllSounds();
    document.getElementById('sound-pad-view').classList.remove('active');
    document.getElementById('song-list-view').classList.add('active');
    updateCacheStorageDisplay();
});

// 4. OUVERTURE D'UNE CHANSON & PRÉCHARGEMENT EN RAM
async function openSong(song) {
    // Débloque l'audio sur iOS lors de la première interaction
    if (audioCtx.state === 'suspended') {
        await audioCtx.resume();
    }

    document.getElementById('song-list-view').classList.remove('active');
    document.getElementById('sound-pad-view').classList.add('active');
    document.getElementById('current-song-title').textContent = song.title;
    
    const overlay = document.getElementById('loading-overlay');
    overlay.style.display = 'flex';

    // Précharge et décode tous les sons de la chanson en mémoire
    audioBuffers = {};
    await Promise.all(song.sounds.map(async (sound) => {
        const response = await fetch(sound.file);
        const arrayBuffer = await response.arrayBuffer();
        audioBuffers[sound.file] = await audioCtx.decodeAudioData(arrayBuffer);
    }));

    overlay.style.display = 'none';
    renderPads(song.sounds);
    updateCacheStorageDisplay();
}

// 5. GÉNÉRATION DE LA GRILLE ADAPTATIVE
function renderPads(sounds) {
    const grid = document.getElementById('pads-grid');
    grid.innerHTML = '';

    // Nombre total de cases (sons + 1 bouton STOP)
    const totalItems = sounds.length + 1;
    
    // Calcul automatique des colonnes et lignes pour tenir sur 1 écran
    const cols = totalItems <= 4 ? 1 : 2;
    const rows = Math.ceil(totalItems / cols);
    
    grid.style.gridTemplateColumns = `repeat(${cols}, 1fr)`;
    grid.style.gridTemplateRows = `repeat(${rows}, 1fr)`;

    // Création des rectangles de sons
    sounds.forEach((sound) => {
        const buffer = audioBuffers[sound.file];
        const duration = buffer.duration;
        
        const pad = document.createElement('div');
        pad.className = 'pad';
        pad.innerHTML = `
            <div class="pad-title">${sound.name}</div>
            <div class="pad-time" data-duration="${duration.toFixed(1)}">${formatTime(duration)}</div>
        `;

        // Utilisation de 'touchstart' ou 'pointerdown' pour 0ms de latence tactile
        pad.addEventListener('pointerdown', (e) => {
            e.preventDefault();
            playSound(sound.file, pad, duration);
        });

        grid.appendChild(pad);
    });

    // Création du rectangle spécial STOP
    const stopPad = document.createElement('div');
    stopPad.className = 'pad stop-pad';
    stopPad.textContent = 'STOP';
    stopPad.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        stopAllSounds();
    });
    grid.appendChild(stopPad);
}

// 6. LECTURE INSTANTANÉE & GESTION DU TEMPS RESTANT
function playSound(file, padElement, duration) {
    // Coupe immédiatement le son en cours (empêche la superposition)
    stopAllSounds();

    const source = audioCtx.createBufferSource();
    source.buffer = audioBuffers[file];
    source.connect(audioCtx.destination);
    source.start(0);

    currentSource = source;
    padElement.classList.add('playing');

    const startTime = audioCtx.currentTime;
    const timeDisplay = padElement.querySelector('.pad-time');

    // Mise à jour du temps restant toutes les 100ms
    timerInterval = setInterval(() => {
        const elapsed = audioCtx.currentTime - startTime;
        const remaining = Math.max(0, duration - elapsed);
        timeDisplay.textContent = `-${formatTime(remaining)} / ${formatTime(duration)}`;

        if (remaining <= 0) {
            stopAllSounds();
        }
    }, 100);

    source.onended = () => {
        if (currentSource === source) {
            stopAllSounds();
        }
    };
}

function stopAllSounds() {
    if (currentSource) {
        try { currentSource.stop(); } catch (e) {}
        currentSource = null;
    }
    if (timerInterval) {
        clearInterval(timerInterval);
        timerInterval = null;
    }
    // Réinitialise l'affichage de tous les pads
    document.querySelectorAll('.pad:not(.stop-pad)').forEach(pad => {
        pad.classList.remove('playing');
        const timeEl = pad.querySelector('.pad-time');
        const origDuration = parseFloat(timeEl.dataset.duration);
        timeEl.textContent = formatTime(origDuration);
    });
}

function formatTime(seconds) {
    const mins = Math.floor(seconds / 60);
    const secs = (seconds % 60).toFixed(1);
    return mins > 0 ? `${mins}:${secs.padStart(4, '0')}` : `${secs}s`;
}