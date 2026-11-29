let lecteurAudio = new Audio();
let carteActive = null;
let intervalleCompteARebours = null;

// Enregistrement du Service Worker pour le hors-ligne
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js');
}

// Formatage des secondes en MM:SS
function formaterTemps(secondes) {
  if (isNaN(secondes) || secondes < 0) return "00:00";
  const min = Math.floor(secondes / 60);
  const sec = Math.floor(secondes % 60);
  return `${min.toString().padStart(2, '0')}:${sec.toString().padStart(2, '0')}`;
}

// Arrêter tout son en cours
function arreterTout() {
  lecteurAudio.pause();
  lecteurAudio.currentTime = 0;
  clearInterval(intervalleCompteARebours);
  if (carteActive) {
    carteActive.classList.remove('en-lecture');
    const infoDuree = carteActive.querySelector('.duree-son');
    infoDuree.textContent = `Durée : ${carteActive.dataset.dureeTotale}`;
    carteActive = null;
  }
}

// Charger la configuration
fetch('config.json')
  .then(reponse => reponse.json())
  .then(donnees => {
    const listeEl = document.getElementById('liste-chansons');
    donnees.chansons.forEach(chanson => {
      const li = document.createElement('li');
      li.textContent = chanson.titre;
      li.onclick = () => ouvrirChanson(chanson);
      listeEl.appendChild(li);
    });
  });

function ouvrirChanson(chanson) {
  arreterTout();
  document.getElementById('ecran-chansons').classList.remove('actif');
  document.getElementById('ecran-sons').classList.add('actif');
  document.getElementById('titre-chanson-active').textContent = chanson.titre;

  const grille = document.getElementById('grille-sons');
  grille.innerHTML = '';

  // Création d'un rectangle par son
  chanson.sons.forEach(son => {
    const carte = document.createElement('div');
    carte.className = 'carte-son';
    carte.dataset.dureeTotale = '--:--';

    const titre = document.createElement('div');
    titre.className = 'nom-son';
    titre.textContent = son.nom;

    const duree = document.createElement('div');
    duree.className = 'duree-son';
    duree.textContent = 'Chargement...';

    carte.appendChild(titre);
    carte.appendChild(duree);
    grille.appendChild(carte);

    // Préchargement des métadonnées pour afficher la durée
    const audioTemp = new Audio(son.fichier);
    audioTemp.addEventListener('loadedmetadata', () => {
      const texteDuree = formaterTemps(audioTemp.duration);
      carte.dataset.dureeTotale = texteDuree;
      duree.textContent = `Durée : ${texteDuree}`;
    });

    // Clic sur le rectangle
    carte.onclick = () => {
      arreterTout();
      lecteurAudio.src = son.fichier;
      lecteurAudio.play();

      carteActive = carte;
      carte.classList.add('en-lecture');

      intervalleCompteARebours = setInterval(() => {
        const restant = lecteurAudio.duration - lecteurAudio.currentTime;
        duree.textContent = `Durée : ${carte.dataset.dureeTotale} | Restant : ${formaterTemps(restant)}`;
      }, 250);

      lecteurAudio.onended = () => arreterTout();
    };
  });

  // Ajout du rectangle spécial STOP
  const btnStop = document.createElement('div');
  btnStop.className = 'carte-son stop';
  btnStop.textContent = 'STOP';
  btnStop.onclick = arreterTout;
  grille.appendChild(btnStop);
}

document.getElementById('btn-retour').onclick = () => {
  arreterTout();
  document.getElementById('ecran-sons').classList.remove('actif');
  document.getElementById('ecran-chansons').classList.add('actif');
};