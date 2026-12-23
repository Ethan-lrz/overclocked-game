// Taille logique du jeu, toutes les positions des mini-jeux sont calculées avec
const W = 600,
  H = 520,
  GAME_H = 462;
const FONT = "'Fredoka One',cursive";

const wrapperEl = document.getElementById('wrapper');
const stageEl = document.getElementById('stage');
const controlsEl = document.getElementById('touch-controls');
const gameArea = document.getElementById('game-area');
const uiLayer = document.getElementById('ui-layer');
const timerFill = document.getElementById('timer-fill');
const instrEl = document.getElementById('instruction');
const resultEl = document.getElementById('result-flash');
const transEl = document.getElementById('transition');

let state = { lives: 3, score: 0, gamesPlayed: 0, speed: 1, active: false };
let keys = {};
let stageScale = 1; // zoom appliqué à la zone de jeu sur petit écran

document.addEventListener('keydown', e => {
  keys[e.code] = true;
});
document.addEventListener('keyup', e => {
  keys[e.code] = false;
});

function sleep(ms) {
  return new Promise(r => setTimeout(r, ms));
}

function showScreen(id) {
  document.getElementById(id).style.display = 'flex';
}
function hideScreen(id) {
  document.getElementById(id).style.display = 'none';
}

// ===== MUSIQUE =====

const MUSIC_VOLUME = 0.5;

function makeTrack(src) {
  const t = new Audio();
  // sur téléphone on ne télécharge la musique que quand on la joue
  t.preload = matchMedia('(pointer: coarse)').matches ? 'none' : 'auto';
  t.src = src;
  t.loop = true;
  t.volume = MUSIC_VOLUME;
  return t;
}

const TRACKS = {
  menu: makeTrack('songs/boucle-pixel-chill-Menu.mp3'),
  game: makeTrack('songs/boucle-pixel-chill-Jeu.mp3'),
  boss: makeTrack('songs/BOSS-FIGHT.mp3'),
};

let currentTrack = null;
let musicMuted = false;

function playTrack(name) {
  if (currentTrack === TRACKS[name]) return;
  if (currentTrack) {
    const old = currentTrack;
    fade(old, MUSIC_VOLUME, 0, () => {
      old.pause();
      old.currentTime = 0;
    });
  }
  currentTrack = TRACKS[name];
  currentTrack.muted = musicMuted;
  currentTrack.currentTime = 0;
  currentTrack.play().catch(() => {});
  fade(currentTrack, 0, MUSIC_VOLUME);
}

// Sur iPhone track.volume reste toujours à 1, donc on garde le volume dans une variable
function fade(track, from, to, cb) {
  clearInterval(track._fade);
  let vol = from;
  track.volume = vol;
  track._fade = setInterval(() => {
    vol = to > vol ? Math.min(to, vol + 0.05) : Math.max(to, vol - 0.05);
    track.volume = vol;
    if (vol === to) {
      clearInterval(track._fade);
      if (cb) cb();
    }
  }, 40);
}

function toggleMute() {
  musicMuted = !musicMuted;
  Object.values(TRACKS).forEach(t => {
    t.muted = musicMuted;
  });

  const src = musicMuted ? 'img/soundoff.png' : 'img/soundon.png';
  document.getElementById('mute-hud-img').src = src;
  document.getElementById('mute-title-img').src = src;

  // sinon le bouton garde le focus et la barre espace recoupe le son en pleine partie
  if (document.activeElement) document.activeElement.blur();
}

// Les navigateurs mobiles bloquent le son tant que le joueur n'a pas touché l'écran,
// et l'iPhone le demande pour chaque musique séparément
let audioUnlocked = false;

function unlockAudio() {
  if (!audioUnlocked) {
    audioUnlocked = true;
    if (matchMedia('(pointer: coarse)').matches) {
      Object.values(TRACKS).forEach(t => {
        if (t === currentTrack) return;
        t.muted = true;
        t.play()
          .then(() => {
            if (t !== currentTrack) {
              t.pause();
              t.currentTime = 0;
            }
            t.muted = musicMuted;
          })
          .catch(() => {
            t.muted = musicMuted;
          });
      });
    }
  }
  if (currentTrack && currentTrack.paused) currentTrack.play().catch(() => {});
}
['touchend', 'click', 'keydown'].forEach(type => document.addEventListener(type, unlockAudio, true));

document.addEventListener('visibilitychange', () => {
  if (!currentTrack) return;
  if (document.hidden) currentTrack.pause();
  else currentTrack.play().catch(() => {});
});

// ===== CLASSEMENT (Supabase) =====

const SUPABASE_URL = 'https://vfwlbwbjlwcwybgjwnvp.supabase.co';
const SUPABASE_ANON_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InZmd2xid2JqbHdjd3liZ2p3bnZwIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzMxMzg0NTUsImV4cCI6MjA4ODcxNDQ1NX0.s_ybYWCmZXws0-DHLw-Q4SatdCqFPUVZLD4JeJDo8uU';

async function sbFetch(path, options = {}) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    ...options,
    headers: {
      apikey: SUPABASE_ANON_KEY,
      Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
      'Content-Type': 'application/json',
      Prefer: 'return=minimal',
    },
  });
  if (!res.ok) throw new Error(`Supabase error ${res.status}: ${await res.text()}`);
  return options.method ? null : res.json();
}

async function saveScore(username, score, gamesPlayed, speed) {
  try {
    const body = JSON.stringify({
      username,
      score,
      games_played: gamesPlayed,
      speed_max: parseFloat(speed.toFixed(1)),
      updated_at: new Date().toISOString(),
    });
    const byName = `scores?username=eq.${encodeURIComponent(username)}`;
    const known = await sbFetch(`${byName}&select=score`);

    // un seul score par pseudo, remplacé seulement s'il est battu
    if (!known.length) {
      await sbFetch('scores', { method: 'POST', body });
    } else if (score > known[0].score) {
      await sbFetch(`${byName}&score=lt.${score}`, { method: 'PATCH', body });
    }
  } catch (e) {
    console.warn('saveScore failed:', e);
  }
}

async function loadLeaderboard() {
  try {
    return await sbFetch('scores?select=username,score,games_played,speed_max&order=score.desc&limit=10');
  } catch (e) {
    console.warn('loadLeaderboard failed:', e);
    return [];
  }
}

// Les pseudos viennent des joueurs, on évite qu'ils injectent du HTML dans la page
function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
}

function rankHtml(i) {
  return i < 3 ? `<img src="img/medaille_${i + 1}.png">` : `#${i + 1}`;
}

function scoreHtml(tag, score) {
  return `<${tag} class="lb-score-val" data-score="${Number(score)}">0 pts</${tag}>`;
}

function animateScores(container) {
  setTimeout(() => {
    container.querySelectorAll('.lb-score-val').forEach((el, i) => {
      setTimeout(() => animateCounter(el, 0, parseInt(el.dataset.score), 800, 'small'), i * 120);
    });
  }, 100);
}

let lobbyLeaderboardInterval = null;

function showLobbyLeaderboard() {
  showScreen('lobby-leaderboard-overlay');
  renderLobbyLeaderboard();
  clearInterval(lobbyLeaderboardInterval);
  lobbyLeaderboardInterval = setInterval(renderLobbyLeaderboard, 15000);
}

function closeLobbyLeaderboard() {
  hideScreen('lobby-leaderboard-overlay');
  clearInterval(lobbyLeaderboardInterval);
}

async function renderLobbyLeaderboard() {
  const container = document.getElementById('lobby-lb-list');
  const scores = await loadLeaderboard();
  if (!scores.length) {
    container.innerHTML = '<div class="lb-message lb-empty">Aucun score encore — sois le premier !</div>';
    return;
  }

  container.innerHTML = scores
    .map(
      (s, i) => `
    <div class="lb-row ${i < 3 ? 'top3' : ''}">
      <span class="lb-rank">${rankHtml(i)}</span>
      <span class="lb-name">${escapeHtml(s.username)}</span>
      <div class="lb-right">
        ${scoreHtml('div', s.score)}
        <div class="lb-details">${Number(s.games_played)} jeux • x${Number(s.speed_max || 1).toFixed(1)}</div>
      </div>
    </div>`
    )
    .join('');
  animateScores(container);

  document.getElementById('lb-last-updated').textContent =
    `Dernière mise à jour : ${new Date().toLocaleTimeString('fr-FR')}`;
}

// Classement de l'écran game over, avec la place du joueur s'il n'est pas dans le top 10
async function renderLeaderboard(playerName) {
  const container = document.getElementById('leaderboard-list');
  container.innerHTML = '<div class="lb-message">Chargement...</div>';

  const scores = await loadLeaderboard();
  if (!scores.length) {
    container.innerHTML = '<div class="lb-message">Aucun score encore — sois le premier !</div>';
    return;
  }

  const isPlayer = s => s.username.toLowerCase() === playerName.toLowerCase();
  let html = scores
    .map(
      (s, i) => `
    <div class="lb-row ${isPlayer(s) ? 'me' : ''}">
      <span class="lb-rank">${rankHtml(i)}</span>
      <span class="lb-name">${escapeHtml(s.username)}</span>
      ${scoreHtml('span', s.score)}
    </div>`
    )
    .join('');

  if (playerName && !scores.some(isPlayer)) {
    const all = await sbFetch('scores?select=username,score&order=score.desc').catch(() => []);
    const idx = all.findIndex(isPlayer);
    if (idx >= 0) {
      html += `
        <div class="lb-player">
          <div class="lb-row">
            <span class="lb-rank">#${idx + 1}</span>
            <span class="lb-name">👤 ${escapeHtml(all[idx].username)}</span>
            ${scoreHtml('span', all[idx].score)}
          </div>
        </div>`;
    }
  }

  container.innerHTML = html;
  animateScores(container);
}

// ===== MENUS =====

let currentUsername = '';

function launchFromIntro() {
  const intro = document.getElementById('intro-overlay');
  if (intro.classList.contains('fade-out')) return;
  intro.classList.add('fade-out');
  setTimeout(() => {
    intro.style.display = 'none';
  }, 500);
}

function showUsernameScreen() {
  hideScreen('screen-title');
  showScreen('screen-username');
  setTimeout(() => document.getElementById('username-input').focus(), 100);
}

function confirmUsername() {
  const input = document.getElementById('username-input');
  const name = input.value.trim();
  if (!name) {
    input.style.borderColor = '#ff3cac';
    input.placeholder = '⚠️ Donne un pseudo !';
    return;
  }
  currentUsername = name.substring(0, 16);
  input.blur(); // ferme le clavier du téléphone
  hideScreen('screen-username');
  startGame();
}

function backToTitle() {
  hideScreen('screen-username');
  showScreen('screen-title');
  document.getElementById('username-input').value = '';
}

function showCredits() {
  hideScreen('screen-title');
  showScreen('screen-credits');
}

function closeCredits() {
  hideScreen('screen-credits');
  showScreen('screen-title');
}

function goToLobby() {
  hideScreen('screen-gameover');
  showScreen('screen-title');
}

document.addEventListener('keydown', e => {
  if (e.key !== 'Enter') return;
  if (document.getElementById('screen-username').style.display === 'flex') confirmUsername();
  launchFromIntro();
});

// ===== INFOS DES MINI-JEUX =====
// Même ordre que MINIGAMES, le boss est en dernier

const GAME_INFO = [
  {
    icon: '🖱️',
    name: 'Spam Click',
    ctrl: 'Clic',
    desc: 'Clique le plus rapidement possible sur le bouton central !',
    controls: ['souris'],
  },
  { icon: '⭐', name: 'Cible mouvante', ctrl: 'Clic', desc: 'Attrape la cible mouvante !', controls: ['souris'] },
  {
    icon: '🔥',
    name: 'Flammes',
    ctrl: 'Clic',
    desc: 'Éteins les flammes en cliquant sur elles !',
    controls: ['souris'],
  },
  {
    icon: '⚡',
    name: 'Timing Bar',
    ctrl: 'Clic / Espace',
    desc: 'Clique au moment précis indiqué !',
    controls: ['souris', "barre d'espace"],
  },
  {
    icon: '🚦',
    name: 'Feu Rouge/Vert',
    ctrl: 'Clic / Espace',
    desc: 'Appuie dès que le feu devient vert !',
    controls: ["barre d'espace"],
  },
  {
    icon: '💨',
    name: 'Dodge',
    ctrl: 'Clic / Espace',
    desc: 'Change de ligne pour esquiver les obstacles !',
    controls: ['souris', "barre d'espace"],
  },
  { icon: '🎨', name: 'Bonne Couleur', ctrl: 'Clic', desc: 'Clique sur la couleur indiquée', controls: ['souris'] },
  { icon: '🔢', name: 'Plus Grand Nombre', ctrl: 'Clic', desc: 'Trouve le plus grand nombre !', controls: ['souris'] },
  {
    icon: '🧠',
    name: 'Mémoire Flash',
    ctrl: 'Clic',
    desc: 'Clique là où était la cible quand elle a disparu !',
    controls: ['souris'],
  },
  { icon: '🚫', name: 'Ne Pas Cliquer', ctrl: 'Résiste !', desc: "N'appuie sur aucun bouton !", controls: ['X'] },
  {
    icon: '🎚️',
    name: 'Stoppe au Centre',
    ctrl: 'Clic / Espace',
    desc: 'Arrête-toi au centre !',
    controls: ["barre d'espace"],
  },
  {
    icon: '🖱️',
    name: 'Scroll',
    ctrl: 'Molette',
    desc: 'Scroll pour faire augmenter la jauge !',
    controls: ['molette de la souris'],
  },
  {
    icon: '🏆',
    name: 'Bonneteau',
    ctrl: 'Clic',
    desc: 'Sois attentif et clique sur le bon gobelet !',
    controls: ['souris'],
  },
  {
    icon: '💥',
    name: 'Secoue !',
    ctrl: 'Souris rapide',
    desc: 'Frotte la tache le plus vite possible !',
    controls: ['souris'],
  },
  {
    icon: '⬆️',
    name: 'Maintien Zone',
    ctrl: 'Espace',
    desc: 'Reste dans la zone indiquée dans la jauge !',
    controls: ["barre d'espace"],
  },
  { icon: '🏹', name: 'Arc & Cible', ctrl: 'Clic / Espace', desc: 'Tire sur la cible !', controls: ["barre d'espace"] },
  {
    icon: '⭐',
    name: 'Attrape la chute',
    ctrl: 'Clic',
    desc: 'Clique sur les étoiles, évite les bombes !',
    controls: ['souris'],
  },
  {
    icon: '🎵',
    name: 'Simon Dit',
    ctrl: 'Clic / Clavier',
    desc: 'Répète la séquence en cliquant sur les boutons !',
    controls: ['souris'],
  },
  {
    icon: '⚖️',
    name: 'Équilibre',
    ctrl: 'Souris',
    desc: 'Équilibre la boule sur la plateforme !',
    controls: ['souris'],
  },
  {
    icon: '🦔',
    name: 'Tape la Taupe',
    ctrl: 'Clic',
    desc: 'Tape la taupe quand elle apparaît !',
    controls: ['souris'],
  },
  {
    icon: '✏️',
    name: 'Suis le Chemin',
    ctrl: 'Clic + Souris',
    desc: 'Dessine le chemin sans toucher les bords !',
    controls: ['souris'],
  },
  {
    icon: '🧱',
    name: 'Casse-Briques',
    ctrl: 'Souris / A-D',
    desc: 'Normalement vous connaissez déjà ce jeu...',
    controls: ['souris'],
  },
  {
    icon: '🎨',
    name: 'Trie les Couleurs',
    ctrl: 'Drag & Drop',
    desc: 'Range les ballons dans les cases de couleur !',
    controls: ['souris'],
  },
  {
    icon: '🕳️',
    name: 'Esquive Verticale',
    ctrl: 'Souris / A-D',
    desc: 'Faufile toi dans les trous !',
    controls: ['souris'],
  },
  { icon: '🔷', name: 'Bonne Forme', ctrl: 'Clic', desc: 'Clique sur la bonne forme !', controls: ['souris'] },
  {
    icon: '🔢',
    name: 'Compte à Rebours',
    ctrl: 'Clic',
    desc: "Appuie sur tous les chiffres dans l'ordre décroissant !",
    controls: ['souris'],
  },
  {
    icon: '📊',
    name: 'Rapide ou Lent',
    ctrl: 'Clic / Espace',
    desc: 'Arrête toi au centre !',
    controls: ["barre d'espace"],
  },
  {
    icon: '🪞',
    name: 'Miroir',
    ctrl: 'Souris / WASD',
    desc: 'Amène les deux boules dans leur réceptacle !',
    controls: ['souris'],
  },
  {
    icon: '🎹',
    name: 'Piano',
    ctrl: 'Clic / A-Z-E-R',
    desc: 'Répète la séquence en cliquant sur les touches !',
    controls: ['AZER'],
  },
  {
    icon: '🎈',
    name: 'Inflation',
    ctrl: 'Clic + Espace',
    desc: 'Gonfle le ballon sans le faire éclater !',
    controls: ['souris'],
  },
  {
    icon: '🔢',
    name: "Clique dans l'ordre",
    ctrl: 'Clic',
    desc: "Clique sur les chiffres dans l'ordre croissant !",
    controls: ['souris'],
  },
  {
    icon: '🌀',
    name: 'Labyrinthe Clavier',
    ctrl: 'WASD / Flèches',
    desc: "Mène la souris jusqu'au fromage !",
    controls: ['flèches directionnelles'],
  },
  {
    icon: '🔥',
    name: 'Chaud Froid',
    ctrl: 'Souris',
    desc: "Plus la loupe devient rouge, plus tu es proche de l'objet caché !",
    controls: ['souris'],
  },
  { icon: '✂️', name: 'Coupe le Bon Fil', ctrl: 'Clic', desc: 'Coupe le bon fil !', controls: ['souris'] },
  { icon: '🌀', name: 'Gyroscope', ctrl: 'Souris / WASD', desc: 'Reste dans la zone !', controls: ['souris'] },
  { icon: '⚡', name: "Attrape l'Éclair", ctrl: 'Clic', desc: "Attrape l'éclair !", controls: ['souris'] },
  { icon: '🔗', name: 'Connecte les Points', ctrl: 'Drag', desc: 'Relie les paires !', controls: ['souris'] },
  { icon: '💡', name: 'Éteins les Lumières', ctrl: 'Clic', desc: 'Éteins les lumières !', controls: ['souris'] },
  {
    icon: '🐍',
    name: 'Snake Micro',
    ctrl: 'WASD / Flèches',
    desc: 'Joue au Snake !',
    controls: ['flèches directionnelles'],
  },
  { icon: '🪞', name: 'Dessin Miroir', ctrl: 'Clic', desc: 'Dessine le motif dans le miroir !', controls: ['souris'] },
  { icon: '🎯', name: 'Whack-a-Color', ctrl: 'Clic', desc: 'Tape la couleur correcte !', controls: ['souris'] },
  {
    icon: '⬅️',
    name: 'Réflexe Direction',
    ctrl: 'Flèches / WASD',
    desc: 'Réponds rapidement à la direction !',
    controls: ['flèches directionnelles'],
  },
  { icon: '🧽', name: 'Éponge', ctrl: 'Clic', desc: "Clique sur l'éponge le plus possible !", controls: ['souris'] },
  { icon: '2️⃣', name: 'Double Clic Exact', ctrl: 'Clic ×2', desc: 'Double clique exactement !', controls: ['souris'] },
  {
    icon: '📐',
    name: 'Trajectoire',
    ctrl: 'Clic',
    desc: 'Suis la trajectoire et clique là où elle va atterrir !',
    controls: ['souris'],
  },
  { icon: '🏓', name: 'Pong Solo', ctrl: 'Souris / A-D', desc: 'Joue au Pong !', controls: ['souris'] },
  { icon: '🏃', name: 'Saute !', ctrl: 'Espace / Clic', desc: 'Saute !', controls: ["barre d'espace"] },
  { icon: '🕵️', name: "Trouve l'Imposteur", ctrl: 'Clic', desc: "Trouve l'imposteur !", controls: ['souris'] },
  { icon: '🔤', name: 'Mots Mêlés', ctrl: 'Clic', desc: 'Trouve le mot caché !', controls: ['souris'] },
  {
    icon: '🔑',
    name: 'Rotation',
    ctrl: 'Clic + Espace',
    desc: 'Tourne la clé dans le bon sens !',
    controls: ['souris'],
  },
  {
    icon: '🚀',
    name: 'Anti-Gravité',
    ctrl: 'Espace / Clic',
    desc: 'Saute en évitant les obstacles !',
    controls: ["barre d'espace"],
  },
  {
    icon: '➕',
    name: 'Addition Rapide',
    ctrl: 'Clic',
    desc: "Trouve le résultat de l'addition !",
    controls: ['souris'],
  },
  { icon: '🧲', name: 'Magnétisme', ctrl: 'Souris', desc: "Attire les billes avec l'aimant !", controls: ['souris'] },
  {
    icon: '🧩',
    name: 'Puzzle Glissant',
    ctrl: 'Drag',
    desc: 'Remets les pièces dans le bon ordre !',
    controls: ['souris'],
  },
  {
    icon: '💨',
    name: 'Survie Maximum',
    ctrl: 'Souris / WASD',
    desc: 'Survis en évitant les petits coquins qui veulent ta peau !',
    controls: ['souris'],
  },
  {
    icon: '🔢',
    name: 'Pair ou Impair',
    ctrl: 'Clic',
    desc: 'Indique si le nombre est pair ou impair !',
    controls: ['souris'],
  },
  {
    icon: '🏅',
    name: 'Saut en Longueur',
    ctrl: 'Espace / Clic',
    desc: 'Maintiens pour charger, relâche pour sauter sur le bateau !',
    controls: ['souris', "barre d'espace"],
  },
  {
    icon: '🥷',
    name: 'Attrape le Voleur',
    ctrl: 'Clic',
    desc: 'Mets la main sur ce satané voleur de malheur !',
    controls: ['souris'],
  },
  {
    icon: '🐇',
    name: 'Le Plus Rapide',
    ctrl: 'Clic',
    desc: 'Clique sur le plus rapide des deux !',
    controls: ['souris'],
  },
  { icon: '🤹', name: 'Jonglage', ctrl: 'Clic', desc: 'Jongle avec les balles !', controls: ['souris'] },
  {
    icon: '⌨️',
    name: 'Typage Rapide',
    ctrl: 'Clavier',
    desc: 'Tape les caractères aussi rapidement que possible !',
    controls: ['clavier'],
  },
  { icon: '🔍', name: 'Photo Floue', ctrl: 'Clic', desc: "Trouve l'objet flouté !", controls: ['souris'] },
  {
    icon: '🔄',
    name: 'Contrôles Inversés',
    ctrl: 'Espace / Clic',
    desc: 'Atteins la cible avec les contrôles inversés !',
    controls: ['flèches directionnelles'],
  },
  { icon: '🧙', name: 'Sorcier', ctrl: 'Clic', desc: 'Retiens et répète la séquence !', controls: ['souris'] },
  {
    icon: '🌊',
    name: 'Marée Haute',
    ctrl: 'WASD + Espace',
    desc: 'Grimpe de plateforme en plateforme, ne coule pas !',
    controls: ['flèches directionnelles', "barre d'espace"],
  },
  {
    icon: '👨‍🍳',
    name: 'Cuisto Dingo',
    ctrl: 'Clic',
    desc: 'Attrape les ingrédients en faisant attention aux ordures !',
    controls: ['souris'],
  },
  { icon: '👻', name: 'Chasse aux Fantômes', ctrl: 'Clic', desc: 'Chasse les fantômes !', controls: ['souris'] },
  { icon: '🔣', name: 'Équation', ctrl: 'Clic', desc: "Résous l'équation !", controls: ['souris'] },
  {
    icon: '〰️',
    name: 'Résonance',
    ctrl: 'Espace / Clic',
    desc: 'Appuie quand les deux balles sont synchronisées',
    controls: ['souris'],
  },
  { icon: '🕐', name: "Montre l'Heure", ctrl: 'Clic', desc: "Indique l'heure sur l'horloge!", controls: ['souris'] },
  { icon: '🧱', name: 'Empile', ctrl: 'Espace / Clic', desc: 'Empile les blocs !', controls: ["barre d'espace"] },
  { icon: '⚖️', name: 'Balance Cosmique', ctrl: 'Clic', desc: 'Équilibre la balance !', controls: ['souris'] },
  { icon: '🎤', name: 'Karaoké Silencieux', ctrl: 'Clic', desc: 'Répète la séquence !', controls: ['souris'] },
  {
    icon: '🤖',
    name: 'Robot',
    ctrl: 'Clic',
    desc: "Programme le robot pour qu'il atteigne sa cible !",
    controls: ['souris'],
  },
  {
    icon: '💀',
    name: 'BOSS',
    ctrl: 'Q-D / Flèches + Espace',
    desc: 'Esquive ses tirs et touche-le 5 fois !',
    controls: ['Q / D', "barre d'espace"],
  },
];

// ===== MODE LIBRE =====

let isManualMode = false;
let manualSpeed = 1;
let manualIndex = 0;
let manualRun = 0; // change à chaque lancement ou retour à la liste

function buildManualGrid() {
  const grid = document.getElementById('manual-grid');
  grid.innerHTML = '';

  GAME_INFO.forEach((info, i) => {
    const game = MINIGAMES[i] || BOSS_GAME;
    const card = document.createElement('div');
    card.className = 'mg-card';
    if (game === BOSS_GAME) {
      card.style.borderColor = 'rgba(255,60,172,0.3)';
      card.style.background = 'rgba(255,60,172,0.07)';
    }
    card.innerHTML = `
      <div class="card-icon">${info.icon}</div>
      <div class="card-name">${info.name}</div>
      <div class="card-ctrl">${touchMode ? touchLabel(game) : info.ctrl}</div>
    `;
    card.addEventListener('click', () => launchManualGame(i));
    grid.appendChild(card);
  });
}

function openManual() {
  playTrack('menu');
  isManualMode = true;
  hideScreen('screen-title');
  showScreen('screen-manual');
  buildManualGrid();
}

function closeManual() {
  playTrack('menu');
  isManualMode = false;
  hideManualBack();
  clearGame();
  hideScreen('screen-manual');
  showScreen('screen-title');
}

document.getElementById('diff-btns').addEventListener('click', e => {
  const btn = e.target.closest('.diff-btn');
  if (!btn) return;
  manualSpeed = parseFloat(btn.dataset.speed);
  document.querySelectorAll('.diff-btn').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
});

function launchManualGame(index) {
  manualRun++;
  manualIndex = index;
  isManualMode = true;
  clearGame();
  hideInstruction();

  hideScreen('screen-manual');
  document.getElementById('manual-back-btn').style.display = 'block';
  wrapperEl.classList.add('manual-playing');

  state.active = true;
  state.speed = manualSpeed;
  state.lives = 3;
  state.score = 0;
  updateHUD();

  const game = MINIGAMES[index] || BOSS_GAME;
  const isBoss = game === BOSS_GAME;
  if (!isBoss) playTrack('menu');

  const name = GAME_INFO[index].name.toUpperCase().replace(/ !$/, '');
  showInstruction(name + ' !', isBoss ? '#ff3cac' : '#a259ff');
  beginRound(game);
}

function backToManualList() {
  manualRun++;
  state.active = false;
  stopTimer();
  clearGame();
  hideInstruction();
  playTrack('menu');
  timerFill.style.width = '100%';
  hideManualBack();
  showScreen('screen-manual');
}

function hideManualBack() {
  document.getElementById('manual-back-btn').style.display = 'none';
  wrapperEl.classList.remove('manual-playing');
}

async function endManualGame() {
  const run = manualRun;
  await sleep(800);
  if (run !== manualRun) return; // le joueur est déjà reparti

  const actions = makeDiv('', {
    position: 'absolute', bottom: '20px', left: '50%', transform: 'translateX(-50%)', whiteSpace: 'nowrap',
    display: 'flex', gap: '10px', zIndex: '600', pointerEvents: 'all',
  });
  [
    ['Rejouer', '', () => launchManualGame(manualIndex)],
    [
      '← Liste',
      ' background:rgba(255,255,255,0.08); box-shadow:none; border:1px solid rgba(255,255,255,0.15);',
      backToManualList,
    ],
  ].forEach(([text, css, action]) => {
    const btn = document.createElement('button');
    btn.className = 'btn';
    btn.style.cssText = 'font-size:15px; padding:9px 24px;' + css;
    btn.textContent = text;
    btn.addEventListener('click', action);
    actions.appendChild(btn);
  });
  uiLayer.appendChild(actions);
}

// ===== AFFICHAGE =====

let timerRaf;

function startTimer(dur, onExpire) {
  const start = performance.now();
  const total = dur * 2000; // les durées des mini-jeux comptent double
  timerFill.style.transition = 'none';
  timerFill.style.width = '100%';
  timerFill.style.background = 'linear-gradient(90deg,#00f5d4,#ff3cac)';

  function tick() {
    const pct = Math.max(0, 1 - (performance.now() - start) / total);
    timerFill.style.width = pct * 100 + '%';
    if (pct < 0.3) timerFill.style.background = 'linear-gradient(90deg,#ff6b35,#ff3cac)';
    else if (pct < 0.6) timerFill.style.background = 'linear-gradient(90deg,#ffe000,#00f5d4)';
    if (!state.active) return;
    if (pct > 0) timerRaf = requestAnimationFrame(tick);
    else onExpire();
  }
  cancelAnimationFrame(timerRaf);
  timerRaf = requestAnimationFrame(tick);
}

function stopTimer() {
  cancelAnimationFrame(timerRaf);
}

function showInstruction(text, color) {
  instrEl.textContent = text;
  instrEl.style.background = 'rgba(0, 0, 0, 0.5)';
  instrEl.style.border = `2px solid ${color}`;
  instrEl.style.transition = 'none';
  instrEl.style.opacity = '1';
  instrEl.style.transform = 'translateX(-50%) scale(1.3)';
  setTimeout(() => {
    instrEl.style.transition = 'transform 0.25s cubic-bezier(0.34,1.56,0.64,1)';
    instrEl.style.transform = 'translateX(-50%) scale(1)';
  }, 20);
}

function hideInstruction() {
  instrEl.style.transition = 'opacity 0.15s';
  instrEl.style.opacity = '0';
}

function showResult(win) {
  resultEl.innerHTML = win ? '<img src="img/win.png" alt="Victory">' : '<img src="img/loose.png" alt="Defeat">';
  resultEl.style.opacity = '1';
  resultEl.style.transform = 'scale(1.4)';
  resultEl.style.transition = 'none';
  setTimeout(() => {
    resultEl.style.transition = 'opacity 0.3s, transform 0.3s';
    resultEl.style.opacity = '0';
    resultEl.style.transform = 'scale(1)';
  }, 400);
}

function transition() {
  return new Promise(resolve => {
    transEl.style.transition = 'opacity 0.25s';
    transEl.style.opacity = '1';
    transEl.style.pointerEvents = 'all';
    setTimeout(() => {
      transEl.style.opacity = '0';
      transEl.style.pointerEvents = 'none';
      setTimeout(resolve, 250);
    }, 280);
  });
}

// Score écrit avec les images de chiffres pixel art
const SCORE_SIZES = {
  small: { digit: 17, pts: 21, gap: 2, ptsGap: 3 },
  normal: { digit: 23, pts: 25, gap: 3, ptsGap: 4 },
  large: { digit: 23, pts: 25, gap: 5, ptsGap: 6 },
};

function renderPixelScore(value, size) {
  const s = SCORE_SIZES[size];
  const img = 'width:auto;image-rendering:pixelated;vertical-align:middle;';
  return (
    String(Math.max(0, value))
      .split('')
      .map(d => `<img src="img/${d}_yellow.png" style="height:${s.digit}px;${img}margin-right:${s.gap}px;">`)
      .join('') +
    `<img src="img/pts_yellow.png" style="height:${s.pts}px;${img}margin-left:${s.ptsGap}px;margin-top:4px;">`
  );
}

// Les chiffres défilent au hasard puis s'arrêtent sur le vrai score
function animateCounter(element, from, to, duration, size) {
  const start = performance.now();
  const diff = to - from;

  function tick(now) {
    const progress = Math.min(1, (now - start) / duration);
    if (progress < 0.7) {
      const noise = Math.max(0, Math.round(to + (Math.random() - 0.5) * Math.abs(diff) * (1 - progress) * 1.5));
      element.innerHTML = renderPixelScore(noise, size);
      element.style.filter = `hue-rotate(${Math.random() * 60}deg) brightness(${1.2 + Math.random() * 0.5})`;
    } else {
      const eased = 1 - Math.pow(2, -10 * progress);
      element.innerHTML = renderPixelScore(progress < 1 ? Math.round(from + diff * eased) : to, size);
      element.style.filter = '';
    }
    if (progress < 1) requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
}

let lastScore = 0;

function updateHUD() {
  const scoreEl = document.getElementById('score-display');
  if (state.score !== lastScore) {
    animateCounter(scoreEl, lastScore, state.score, 700, 'normal');
    lastScore = state.score;
  } else {
    scoreEl.innerHTML = renderPixelScore(state.score, 'normal');
  }
  document.getElementById('speed-display').textContent = 'x' + state.speed.toFixed(1);
  for (let i = 0; i < 3; i++) {
    const heart = document.getElementById('h' + i);
    const isDead = i >= state.lives;
    heart.classList.toggle('dead', isDead);
    heart.querySelector('img').src = isDead ? 'img/heartnotfull.png' : 'img/heartfull.png';
  }
}

async function showPregameScreen(game, info) {
  const title = document.getElementById('pregame-title');
  const desc = document.getElementById('pregame-desc');
  const controls = document.getElementById('pregame-controls');
  const countdown = document.getElementById('pregame-countdown');
  const screen = document.getElementById('pregame-screen');

  title.textContent = game.instruction;
  title.style.color = game.color;
  desc.textContent = info.desc;

  controls.innerHTML = '';
  (touchMode ? [touchLabel(game)] : info.controls).forEach(ctrl => {
    const tag = document.createElement('div');
    tag.className = 'pregame-ctrl-tag';
    tag.style.borderColor = game.color + '55';
    tag.style.color = game.color;
    tag.textContent = ctrl;
    controls.appendChild(tag);
  });

  screen.style.pointerEvents = 'all';
  screen.classList.add('visible');
  for (let ms = 2200; ms > 0; ms -= 100) {
    countdown.textContent = `▶ dans ${Math.ceil(ms / 1000)}s`;
    await sleep(100);
  }
  countdown.textContent = '▶ GO !';
  screen.classList.remove('visible');
  screen.style.pointerEvents = 'none';
  await sleep(220);
}

// ===== DÉROULEMENT DE LA PARTIE =====

let lastGameIdx = -1;

async function startGame() {
  isManualMode = false;
  hideManualBack();
  playTrack('game');
  state = { lives: 3, score: 0, gamesPlayed: 0, speed: 1, active: false };
  lastGameIdx = -1;
  updateHUD();
  clearGame();
  hideScreen('screen-title');
  hideScreen('screen-gameover');
  timerFill.style.width = '100%';
  hideInstruction();

  showScreen('screen-getready');
  await sleep(800);
  hideScreen('screen-getready');
  nextGame();
}

async function nextGame() {
  state.gamesPlayed++;
  state.speed = Math.min(2.5, 1 + state.gamesPlayed * 0.05);
  updateHUD();

  let game, index;
  if (state.gamesPlayed % 10 === 0) {
    game = BOSS_GAME;
    index = GAME_INFO.length - 1;
  } else {
    // jamais deux fois le même mini-jeu d'affilée
    const pool = MINIGAMES.filter((_, i) => i !== lastGameIdx);
    game = pool[Math.floor(Math.random() * pool.length)];
    index = lastGameIdx = MINIGAMES.indexOf(game);
    playTrack('game');
  }

  await showPregameScreen(game, GAME_INFO[index]);
  showInstruction(game.instruction, game.color);
  state.active = true;
  beginRound(game);
}

function beginRound(game) {
  setTouchGame(game);
  game.init();
  adaptHints(game);
  startTimer(game.duration / state.speed, () => {
    if (state.active) endMiniGame(false);
  });
}

async function endMiniGame(win) {
  if (!state.active) return;
  state.active = false;
  stopTimer();
  clearGame();
  hideInstruction();
  showResult(win);

  if (isManualMode) {
    endManualGame();
    return;
  }

  if (win) state.score += Math.round(100 * state.speed);
  else state.lives = Math.max(0, state.lives - 1);
  updateHUD();
  await sleep(600);

  if (state.lives <= 0) {
    gameOver();
    return;
  }
  await transition();
  nextGame();
}

function gameOver() {
  playTrack('menu');
  const scoreEl = document.getElementById('go-score');
  scoreEl.innerHTML = renderPixelScore(0, 'large');
  setTimeout(() => animateCounter(scoreEl, 0, state.score, 1200, 'large'), 300);
  document.getElementById('go-stats').textContent =
    `${state.gamesPlayed} mini-jeux • Vitesse max x${state.speed.toFixed(1)}`;
  showScreen('screen-gameover');

  saveScore(currentUsername, state.score, state.gamesPlayed, state.speed).then(() =>
    renderLeaderboard(currentUsername)
  );
}

// ===== OUTILS POUR LES MINI-JEUX =====

// Tout ce qui est créé avec on / later / every / nextFrame est arrêté à la fin du mini-jeu,
// sinon les clics et les timers continuent d'agir dans le jeu suivant
let roundCleanups = [];

function on(target, type, fn, options) {
  target.addEventListener(type, fn, options);
  roundCleanups.push(() => target.removeEventListener(type, fn, options));
}

function onSpace(fn) {
  on(document, 'keydown', e => {
    if (e.code === 'Space') fn();
  });
}

function later(fn, ms) {
  const id = setTimeout(fn, ms);
  roundCleanups.push(() => clearTimeout(id));
  return id;
}

function every(fn, ms) {
  const id = setInterval(fn, ms);
  roundCleanups.push(() => clearInterval(id));
  return id;
}

const frames = new Set();

function nextFrame(fn) {
  const id = requestAnimationFrame(ts => {
    frames.delete(id);
    fn(ts);
  });
  frames.add(id);
  return id;
}

function pause(ms) {
  return new Promise(r => later(r, ms));
}

function clearGame() {
  roundCleanups.forEach(f => f());
  roundCleanups = [];
  frames.forEach(id => cancelAnimationFrame(id));
  frames.clear();
  gameArea.innerHTML = '';
  uiLayer.innerHTML = '';
  uiLayer.style.pointerEvents = '';
  gameArea.style.cursor = uiLayer.style.cursor = '';
  keys = {};
  setTouchGame(null);
}

// Temps écoulé depuis la dernière image, pour avoir la même vitesse sur tous les écrans
function frameDt(ts, lastTs) {
  return lastTs ? Math.min((ts - lastTs) / 1000, 0.05) : 0.016;
}

function px(v) {
  return v + 'px';
}

function makeDiv(cls, style = {}) {
  const d = document.createElement('div');
  d.className = cls;
  Object.assign(d.style, style);
  return d;
}

function makeImg(src, css) {
  const img = document.createElement('img');
  img.src = src;
  img.style.cssText = css;
  return img;
}

function makeSVGEl(tag, attrs = {}) {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  return el;
}

// Image pixel art à placer dans un calque SVG
function makeSprite(attrs) {
  const el = makeSVGEl('image', attrs);
  el.style.imageRendering = 'pixelated';
  return el;
}

function addSvgLayer(clickable = false) {
  const svg = makeSVGEl('svg', { width: W, height: GAME_H });
  svg.style.cssText = 'position:absolute;top:0;left:0;' + (clickable ? '' : 'pointer-events:none;');
  gameArea.appendChild(svg);
  return svg;
}

// Petite consigne grise en bas du jeu
function addHint(text, bottom = 16, fontSize = 12) {
  const hint = makeDiv('', {
    position: 'absolute', bottom: px(bottom), left: '50%', transform: 'translateX(-50%)',
    fontSize: px(fontSize), color: 'rgba(255,255,255,0.3)', pointerEvents: 'none', whiteSpace: 'nowrap',
  });
  hint.textContent = text;
  uiLayer.appendChild(hint);
  return hint;
}

// ===== MINI-JEUX =====
// "duration" est divisée par la vitesse de la partie, init() crée le jeu

const MINIGAMES = [];

// Spam Click
MINIGAMES.push({
  instruction: 'CLIQUE VITE !',
  color: '#00f5d4',
  get duration() {
    return state.speed >= 2 ? 6 : state.speed >= 1.5 ? 5 : 4;
  },
  init() {
    const required = 12;
    let count = 0;
    let done = false;

    const label = makeDiv('', {
      position: 'absolute', top: '30px', left: '50%', transform: 'translateX(-50%)', fontFamily: FONT,
      fontSize: '18px', color: 'rgba(255,255,255,0.5)', whiteSpace: 'nowrap', pointerEvents: 'none',
    });
    label.textContent = `0 / ${required}`;
    uiLayer.appendChild(label);

    const counter = makeDiv('', {
      position: 'absolute', top: '55px', left: '50%', transform: 'translateX(-50%)', fontFamily: FONT,
      fontSize: '64px', color: '#ffe000', textShadow: '0 0 20px rgba(255,224,0,0.6)', pointerEvents: 'none',
    });
    counter.textContent = '0';
    uiLayer.appendChild(counter);

    const btn = makeDiv('', {
      position: 'absolute', left: '50%', top: '50%', transform: 'translate(-50%,-30%)', width: '160px',
      height: '160px', cursor: 'pointer', pointerEvents: 'all', display: 'flex', alignItems: 'flex-end',
      justifyContent: 'center',
    });
    const btnImg = makeImg(
      'img/bouton_pas_presse.png',
      'width:160px;height:auto;image-rendering:pixelated;display:block;'
    );
    btn.appendChild(btnImg);
    uiLayer.appendChild(btn);

    const track = makeDiv('', {
      position: 'absolute', bottom: '30px', left: '60px', right: '60px', height: '12px',
      background: 'rgba(255,255,255,0.08)', borderRadius: '100px',
    });
    const fill = makeDiv('', {
      height: '100%', width: '0%', borderRadius: '100px', background: 'linear-gradient(90deg,#00f5d4,#ffe000)',
      transition: 'width 0.1s',
    });
    track.appendChild(fill);
    uiLayer.appendChild(track);

    btn.addEventListener('click', () => {
      if (done || !state.active) return;
      count++;
      counter.textContent = count;
      label.textContent = `${count} / ${required}`;
      fill.style.width = Math.min(100, (count / required) * 100) + '%';
      btnImg.src = 'img/bouton_presse.png';
      later(() => (btnImg.src = 'img/bouton_pas_presse.png'), 100);
      if (count >= required) {
        done = true;
        endMiniGame(true);
      }
    });
  },
});

// Cible mouvante
MINIGAMES.push({
  instruction: 'ATTRAPE !',
  color: '#ff3cac',
  duration: 4,
  init() {
    let done = false;
    const size = 80;
    const speedCap = Math.min(state.speed, 1.8);
    let x = 150,
      y = 120,
      vx = (2 + Math.random()) * speedCap * (Math.random() > 0.5 ? 1 : -1);
    let vy = (2 + Math.random()) * speedCap * (Math.random() > 0.5 ? 1 : -1);

    const target = makeDiv('', {
      position: 'absolute', width: px(size), height: px(size), background: 'none', cursor: 'pointer',
      pointerEvents: 'all', transition: 'none', imageRendering: 'pixelated',
    });
    const targetImg = document.createElement('img');
    targetImg.src = 'img/cible_mouvante.png';
    targetImg.style.width = px(size);
    targetImg.style.height = px(size);
    targetImg.style.display = 'block';
    targetImg.style.pointerEvents = 'none';
    targetImg.style.imageRendering = 'pixelated';
    targetImg.style.filter = 'drop-shadow(0 0 10px rgba(255,60,172,0.7))';
    target.appendChild(targetImg);

    addHint("Clique sur l'étoile", 20, 13);

    function pos() {
      target.style.left = px(x);
      target.style.top = px(y);
    }
    pos();
    uiLayer.appendChild(target);

    target.addEventListener('click', () => {
      if (done || !state.active) return;
      done = true;
      target.style.transform = 'scale(2)';
      target.style.opacity = '0';
      target.style.transition = 'all 0.3s';
      endMiniGame(true);
    });

    let lastTs;
    function loop(ts) {
      if (!state.active || done) return;
      const f = frameDt(ts, lastTs) * 60;
      lastTs = ts;
      x += vx * f;
      y += vy * f;
      const maxX = W - size,
        maxY = GAME_H - size;
      if (x < 0) {
        x = 0;
        vx = Math.abs(vx);
      }
      if (x > maxX) {
        x = maxX;
        vx = -Math.abs(vx);
      }
      if (y < 0) {
        y = 0;
        vy = Math.abs(vy);
      }
      if (y > maxY) {
        y = maxY;
        vy = -Math.abs(vy);
      }
      pos();
      nextFrame(loop);
    }
    nextFrame(loop);
  },
});

// Flammes
MINIGAMES.push({
  instruction: 'ÉTEINS LES FLAMMES !',
  color: '#ff6b35',
  duration: 5,
  init() {
    let done = false;
    const count = 3;
    let remaining = count;
    const flames = [];

    const positions = [];
    let tries = 0;
    while (positions.length < count && tries < 100) {
      tries++;
      const x = 60 + Math.random() * (W - 120);
      const y = 60 + Math.random() * (GAME_H - 140);
      if (positions.every(p => Math.hypot(p.x - x, p.y - y) > 100)) {
        positions.push({ x, y });
      }
    }

    positions.forEach(p => {
      const f = makeDiv('flame', {
        width: '67px', height: '80px', background: 'none', boxShadow: 'none', left: px(p.x - 36),
        top: px(p.y - 36), cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center',
        fontSize: '0px',
      });
      const img = makeImg('img/fire.gif', 'width:67px;height:80px;image-rendering:pixelated;pointer-events:none;');
      f.appendChild(img);
      uiLayer.appendChild(f);
      flames.push(f);

      let t = Math.random() * Math.PI * 2;
      function pulse() {
        if (!state.active) return;
        t += 0.08 * state.speed;
        const s = 1 + Math.sin(t) * 0.12;
        f.style.transform = `scale(${s})`;
        nextFrame(pulse);
      }
      nextFrame(pulse);

      f.addEventListener('click', () => {
        if (done || !state.active || f.dataset.dead) return;
        f.dataset.dead = '1';

        f.style.transition = 'all 0.2s';
        f.style.transform = 'scale(0)';
        f.style.opacity = '0';
        remaining--;
        if (remaining === 0) {
          done = true;
          endMiniGame(true);
        }
      });
    });
  },
});

// Timing Bar
MINIGAMES.push({
  instruction: 'TIMING PARFAIT !',
  touch: 'space',
  touchTip: "Touche l'écran pour stopper",
  color: '#ffe000',
  duration: 4,
  init() {
    let done = false;
    const barW = 480,
      barH = 28;
    const zoneW = Math.max(85, 140 / state.speed);
    const zoneX = barW / 2 - zoneW / 2;

    const track = makeDiv('timing-track', {
      width: px(barW), height: px(barH), left: '50%', top: '50%', transform: 'translate(-50%, -80px)',
    });
    const zone = makeDiv('timing-zone', {
      left: px(zoneX), width: px(zoneW),
      background: 'linear-gradient(90deg, rgba(0,245,212,0.3), rgba(0,245,212,0.6), rgba(0,245,212,0.3))',
      border: '2px solid #00f5d4', borderRadius: '100px',
    });
    const cursorImg = makeImg(
      'img/eclair_timingbarre.png',
      'width:24px;height:auto;image-rendering:pixelated;display:block;position:absolute;top:50%;transform:translateY(-50%);pointer-events:none;left:0px;'
    );

    track.appendChild(zone);
    track.appendChild(cursorImg);
    uiLayer.appendChild(track);

    const hint = makeDiv('', {
      position: 'absolute', top: '50%', left: '50%', transform: 'translate(-50%, 20px)', fontFamily: FONT,
      fontSize: '14px', color: 'rgba(255,255,255,0.4)', pointerEvents: 'none',
    });
    hint.textContent = 'ESPACE ou CLIC pour stopper';
    uiLayer.appendChild(hint);

    const pressBtn = makeDiv('click-btn', {
      width: '140px', height: '60px', background: 'linear-gradient(135deg,#ffe000,#ff6b35)', left: '50%',
      top: '50%', transform: 'translate(-50%, 60px)', borderRadius: '14px', fontFamily: FONT, fontSize: '22px',
      color: '#000', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px',
      border: 'none', boxShadow: '0 6px 0 rgba(0,0,0,0.4)', pointerEvents: 'all', cursor: 'pointer',
    });
    pressBtn.textContent = '⚡ STOP';
    pressBtn.style.pointerEvents = 'all';
    uiLayer.appendChild(pressBtn);

    let curPos = 0,
      dir = 1,
      speed = 160 + (state.speed - 1) * 120;
    let lastTs;

    function loop(ts) {
      if (!state.active || done) return;
      curPos += dir * speed * frameDt(ts, lastTs);
      lastTs = ts;
      if (curPos >= barW - 24) {
        curPos = barW - 24;
        dir = -1;
      }
      if (curPos <= 0) {
        curPos = 0;
        dir = 1;
      }
      cursorImg.style.left = px(curPos);
      nextFrame(loop);
    }
    nextFrame(loop);

    function tryStop() {
      if (done || !state.active) return;
      done = true;

      const inZone = curPos >= zoneX && curPos <= zoneX + zoneW;
      cursorImg.style.filter = inZone ? 'drop-shadow(0 0 8px #00f5d4)' : 'drop-shadow(0 0 8px red)';
      endMiniGame(inZone);
    }

    pressBtn.addEventListener('click', tryStop);
    onSpace(tryStop);
  },
});

// Feu Rouge/Vert
MINIGAMES.push({
  instruction: 'APPUIE AU VERT !',
  touch: 'space',
  touchTip: "Touche l'écran dès que c'est vert",
  color: '#00ff88',
  duration: 4,
  init() {
    let done = false,
      isGreen = false;

    const street = makeDiv('', {
      position: 'absolute', inset: '0',
      background: 'linear-gradient(180deg, #0d1117 0%, #161b22 60%, #1c2128 100%)', pointerEvents: 'none',
    });
    gameArea.appendChild(street);

    const road = makeDiv('', {
      position: 'absolute', left: '0', right: '0', bottom: '0', height: '120px', background: '#1a1a1a',
      borderTop: '3px solid #333', pointerEvents: 'none',
    });
    for (let i = 0; i < 8; i++) {
      const dash = makeDiv('', {
        position: 'absolute', left: px(40 + i * 72), top: '50%', width: '44px', height: '6px',
        borderRadius: '3px', background: 'rgba(255,220,0,0.5)', transform: 'translateY(-50%)',
        pointerEvents: 'none',
      });
      road.appendChild(dash);
    }
    gameArea.appendChild(road);

    const pole = makeDiv('', {
      position: 'absolute', left: '50%', top: '180px', bottom: '120px', width: '14px', marginLeft: '-7px',
      background: 'linear-gradient(90deg, #555, #888, #555)', borderRadius: '7px', pointerEvents: 'none',
    });
    gameArea.appendChild(pole);

    const base = makeDiv('', {
      position: 'absolute', left: '50%', bottom: '120px', transform: 'translateX(-50%)', width: '40px',
      height: '18px', background: '#666', borderRadius: '6px 6px 0 0', pointerEvents: 'none',
    });
    gameArea.appendChild(base);

    const housing = makeDiv('', {
      position: 'absolute', left: '50%', top: '20px', transform: 'translateX(-50%)', width: '100px',
      height: 'auto', cursor: 'pointer', pointerEvents: 'all',
    });
    const feuImg = makeImg('img/feu_rouge.png', 'width:100px;height:auto;image-rendering:pixelated;display:block;');
    housing.appendChild(feuImg);
    uiLayer.appendChild(housing);

    addHint('🖱️ CLIC ou ESPACE', 16, 13);

    later(() => {
      feuImg.src = 'img/feu_jaune.png';

      const delay = (600 + Math.random() * 1400) / state.speed;
      later(() => {
        feuImg.src = 'img/feu_vert.png';
        isGreen = true;

        later(() => {
          if (!done && state.active) endMiniGame(false);
        }, 700 / state.speed);
      }, delay);
    }, 400);

    function tryPress() {
      if (done || !state.active) return;
      done = true;
      endMiniGame(isGreen);
    }

    housing.addEventListener('click', tryPress);
    on(gameArea, 'click', tryPress);
    on(uiLayer, 'click', tryPress);
    onSpace(tryPress);
  },
});

// Dodge
MINIGAMES.push({
  instruction: 'ÉVITE !',
  touch: 'space',
  touchTip: "Touche l'écran pour changer de ligne",
  color: '#a259ff',
  duration: 5,
  init() {
    let done = false;
    let laneTop = true;
    const lanes = [80, 240];
    const playerX = 60;
    const obsW = 60,
      obsH = 36;
    const obsList = [];
    let obsSpeed = 200 * state.speed;

    const laneEl1 = makeDiv('', {
      position: 'absolute', left: '0', right: '0', top: px(lanes[0] - 40), height: '80px',
      background: 'rgba(255,255,255,0.02)', borderTop: '1px solid rgba(255,255,255,0.05)',
      borderBottom: '1px solid rgba(255,255,255,0.05)',
    });
    const laneEl2 = makeDiv('', {
      position: 'absolute', left: '0', right: '0', top: px(lanes[1] - 40), height: '80px',
      background: 'rgba(255,255,255,0.02)', borderTop: '1px solid rgba(255,255,255,0.05)',
      borderBottom: '1px solid rgba(255,255,255,0.05)',
    });
    gameArea.appendChild(laneEl1);
    gameArea.appendChild(laneEl2);

    const PING_W = 44,
      PING_H = 52;
    const player = makeDiv('', {
      position: 'absolute', width: px(PING_W), height: px(PING_H), left: px(playerX),
      top: px(lanes[0] - PING_H / 2),
    });
    const pingImg = makeImg(
      'img/pingouin.png',
      `width:${PING_W}px;height:${PING_H}px;image-rendering:pixelated;display:block;pointer-events:none;`
    );
    player.appendChild(pingImg);
    gameArea.appendChild(player);

    addHint('CLIC ou ESPACE pour changer de lane', 20, 13);

    function switchLane() {
      if (done || !state.active) return;
      laneTop = !laneTop;
      player.style.top = px(lanes[laneTop ? 0 : 1] - PING_H / 2);
    }

    uiLayer.style.pointerEvents = 'all';
    on(uiLayer, 'click', switchLane);
    on(document, 'keydown', function kd(e) {
      if (
        e.code === 'Space' ||
        e.code === 'ArrowUp' ||
        e.code === 'ArrowDown' ||
        e.code === 'KeyW' ||
        e.code === 'KeyS'
      )
        switchLane();
    });

    let lastSpawn = 0,
      lastTs;
    const spawnInterval = 1100 / state.speed;

    function loop(ts) {
      if (!state.active || done) return;

      const dt = frameDt(ts, lastTs);
      lastTs = ts;

      if (ts - lastSpawn > spawnInterval) {
        lastSpawn = ts;
        const lane = Math.random() > 0.5 ? 0 : 1;
        const obsDiv = makeDiv('', {
          position: 'absolute', width: px(obsW), height: px(obsH), left: px(W), top: px(lanes[lane] - obsH / 2),
        });
        const obsImg = makeImg(
          'img/bouledefeu.png',
          `width:${obsW}px;height:${obsH}px;image-rendering:pixelated;display:block;pointer-events:none;`
        );
        obsDiv.appendChild(obsImg);
        gameArea.appendChild(obsDiv);
        obsList.push({ el: obsDiv, lane, x: W });
      }

      const playerY = laneTop ? 0 : 1;
      const pLeft = playerX,
        pRight = playerX + PING_W;
      const pTop = lanes[playerY] - PING_H / 2,
        pBot = lanes[playerY] + PING_H / 2;

      for (let i = obsList.length - 1; i >= 0; i--) {
        const o = obsList[i];
        o.x -= obsSpeed * dt;
        o.el.style.left = px(o.x);
        if (o.x < -obsW) {
          o.el.remove();
          obsList.splice(i, 1);
          continue;
        }

        const oLeft = o.x + 6,
          oRight = o.x + obsW - 6;
        const oTop = lanes[o.lane] - obsH / 2 + 6,
          oBot = lanes[o.lane] + obsH / 2 - 6;
        if (pRight > oLeft && pLeft < oRight && pBot > oTop && pTop < oBot) {
          done = true;
          endMiniGame(false);
          return;
        }
      }
      nextFrame(loop);
    }

    later(() => {
      if (!done && state.active) {
        done = true;
        endMiniGame(true);
      }
    }, 4800 / state.speed);

    nextFrame(loop);
  },
});

// Bonne Couleur
MINIGAMES.push({
  instruction: 'BONNE COULEUR !',
  color: '#ff3cac',
  duration: 4,
  init() {
    const colors = [
      { hex: '#ff3333', name: 'ROUGE' },
      { hex: '#3388ff', name: 'BLEU' },
      { hex: '#33dd66', name: 'VERT' },
      { hex: '#ffcc00', name: 'JAUNE' },
      { hex: '#ff44cc', name: 'ROSE' },
      { hex: '#00eeff', name: 'CYAN' },
      { hex: '#ff8800', name: 'ORANGE' },
      { hex: '#aa55ff', name: 'VIOLET' },
      { hex: '#C82909', name: 'ROUGE FONCÉ' },
      { hex: '#0044aa', name: 'BLEU FONCÉ' },
      { hex: '#ffffff', name: 'BLANC' },
      { hex: '#888888', name: 'GRIS' },
      { hex: '#1a1a1a', name: 'NOIR' },
      { hex: '#8B4513', name: 'MARRON' },
      { hex: '#FFD700', name: 'OR' },
      { hex: '#C0C0C0', name: 'ARGENT' },
      { hex: '#006400', name: 'VERT FONCÉ' },
      { hex: '#FF69B4', name: 'ROSE CLAIR' },
      { hex: '#00CED1', name: 'TURQUOISE' },
    ];
    const count = Math.min(3 + Math.floor(state.speed), 6);
    const used = new Set();
    const correctIdx = Math.floor(Math.random() * colors.length);
    used.add(correctIdx);

    document.getElementById('instruction').textContent = `CLIQUE : ${colors[correctIdx].name}`;

    const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
    // évite de proposer deux couleurs presque identiques (jaune et or par exemple)
    const colorGap = (h1, h2) => {
      const a = rgb(h1),
        b = rgb(h2);
      return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
    };
    const pool = [correctIdx];
    while (pool.length < count) {
      let ri = Math.floor(Math.random() * colors.length);
      if (!used.has(ri) && pool.every(ci => colorGap(colors[ci].hex, colors[ri].hex) > 100)) {
        used.add(ri);
        pool.push(ri);
      }
    }
    for (let i = pool.length - 1; i > 0; i--) {
      let j = Math.floor(Math.random() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }

    const correctPoolIdx = pool.indexOf(correctIdx);
    let done = false;

    pool.forEach((ci, i) => {
      const isOk = i === correctPoolIdx;
      const cols = Math.ceil(count / 2),
        rows = Math.ceil(count / cols);
      const btnW = 110,
        btnH = 90,
        gapX = 20,
        gapY = 20;
      const totalW = cols * btnW + (cols - 1) * gapX;
      const totalH = rows * btnH + (rows - 1) * gapY;
      const startX = (W - totalW) / 2;
      const startY = (GAME_H - totalH) / 2 - 20;
      const col = i % cols,
        row = Math.floor(i / cols);

      const btn = makeDiv('color-btn', {
        width: px(btnW), height: px(btnH), background: colors[ci].hex,
        boxShadow: `0 6px 0 rgba(0,0,0,0.3), 0 0 20px ${colors[ci].hex}66`,
        left: px(startX + col * (btnW + gapX)), top: px(startY + row * (btnH + gapY)),
      });
      uiLayer.appendChild(btn);

      btn.addEventListener('click', () => {
        if (done || !state.active) return;
        done = true;
        endMiniGame(isOk);
      });
    });
  },
});

// Plus Grand Nombre
MINIGAMES.push({
  instruction: 'CLIQUE LE PLUS GRAND !',
  color: '#ffe000',
  duration: 4,
  init() {
    const count = Math.min(3 + Math.floor(state.speed * 0.5), 5);
    const range = Math.max(5, 50 - Math.round(state.speed * 10));
    const base = 10 + Math.floor(Math.random() * 80);
    const vals = [];
    while (vals.length < count) {
      const v = base + Math.round((Math.random() - 0.5) * 2 * range);
      if (!vals.includes(v)) vals.push(v);
    }
    const biggest = Math.max(...vals);
    for (let i = vals.length - 1; i > 0; i--) {
      let j = Math.floor(Math.random() * (i + 1));
      [vals[i], vals[j]] = [vals[j], vals[i]];
    }

    let done = false;
    const btnW = 100,
      btnH = 80,
      gap = 16;
    const totalW = count * btnW + (count - 1) * gap;
    const startX = (W - totalW) / 2;

    vals.forEach((v, i) => {
      const isOk = v === biggest;
      const btn = makeDiv('num-btn', {
        width: px(btnW), height: px(btnH), left: px(startX + i * (btnW + gap)), top: '50%',
        transform: 'translateY(-50%)',
      });
      btn.textContent = v;
      uiLayer.appendChild(btn);
      btn.addEventListener('click', () => {
        if (done || !state.active) return;
        done = true;
        btn.style.background = isOk ? 'rgba(0,245,212,0.3)' : 'rgba(255,60,172,0.3)';
        endMiniGame(isOk);
      });
    });
  },
});

// Mémoire Flash
MINIGAMES.push({
  instruction: 'MÉMORISE !',
  color: '#a259ff',
  duration: 5,
  init() {
    let phase = 'show';
    let done = false;
    const size = 50;
    const tx = 60 + Math.random() * (W - 120 - size);
    const ty = 40 + Math.random() * (GAME_H - 80 - size);

    const target = makeDiv('memory-target', { width: px(size), height: px(size), left: px(tx), top: px(ty) });
    const targetImg = makeImg(
      'img/cible_mouvante.png',
      `width:${size}px;height:${size}px;image-rendering:pixelated;display:block;pointer-events:none;filter:drop-shadow(0 0 10px rgba(255,60,172,0.7));`
    );
    target.appendChild(targetImg);
    gameArea.appendChild(target);

    const hint = makeDiv('', {
      position: 'absolute', bottom: '20px', left: '50%', transform: 'translateX(-50%)', fontFamily: FONT,
      fontSize: '14px', color: 'rgba(255,255,255,0.4)', pointerEvents: 'none', whiteSpace: 'nowrap',
    });
    hint.textContent = 'Mémorise la position !';
    uiLayer.appendChild(hint);

    const showTime = Math.max(500, 900 / state.speed);
    later(() => {
      target.style.transition = 'opacity 0.2s';
      target.style.opacity = '0';
      hint.textContent = 'Clique là où elle était !';
      document.getElementById('instruction').textContent = 'MAINTENANT !';
      phase = 'click';
    }, showTime);

    on(gameArea, 'click', function onClick(e) {
      if (phase !== 'click' || done || !state.active) return;
      done = true;
      const rect = gameArea.getBoundingClientRect();
      const cx = (e.clientX - rect.left) / stageScale,
        cy = (e.clientY - rect.top) / stageScale;
      const dist = Math.hypot(cx - (tx + size / 2), cy - (ty + size / 2));
      const threshold = Math.max(35, 70 / Math.sqrt(state.speed));
      target.style.opacity = '1';

      endMiniGame(dist < threshold);
    });
  },
});

// Ne Pas Cliquer
MINIGAMES.push({
  instruction: 'NE CLIQUE PAS !',
  color: '#ff3cac',
  duration: 4,
  init() {
    let done = false;

    const bait = makeDiv('bait-circle', {
      width: '140px', height: '140px', background: 'none', boxShadow: 'none', left: '50%', top: '50%',
      transform: 'translate(-50%,-55%)', display: 'flex', alignItems: 'center', justifyContent: 'center',
      fontSize: '0px', borderRadius: '0',
    });
    const baitImg = makeImg(
      'img/police_stop.png',
      'width:180px;height:auto;image-rendering:pixelated;display:block;pointer-events:none;'
    );
    bait.appendChild(baitImg);
    gameArea.appendChild(bait);

    const warning = makeDiv('', {
      position: 'absolute', bottom: '30px', left: '50%', transform: 'translateX(-50%)', fontFamily: FONT,
      fontSize: '16px', color: 'rgba(255,255,255,0.5)', pointerEvents: 'none', whiteSpace: 'nowrap',
    });
    warning.textContent = 'Résiste à la tentation...';
    uiLayer.appendChild(warning);

    let t = 0;
    function pulse() {
      if (!state.active) return;
      t += 0.05 * state.speed;
      const s = 1 + Math.sin(t) * 0.08;
      bait.style.transform = `translate(-50%,-55%) scale(${s})`;
      nextFrame(pulse);
    }
    nextFrame(pulse);

    const winTime = 3600 / state.speed;
    later(() => {
      if (!done && state.active) {
        done = true;
        endMiniGame(true);
      }
    }, winTime);

    let clickEnabled = false;
    // petit délai pour ne pas compter le clic qui a lancé le jeu
    later(() => {
      clickEnabled = true;
    }, 200);

    function onClick() {
      if (!clickEnabled || done || !state.active) return;
      done = true;
      endMiniGame(false);
    }
    on(document, 'click', onClick);
  },
});

// Stoppe au Centre
MINIGAMES.push({
  instruction: 'STOPPE AU CENTRE !',
  touch: 'space',
  touchTip: "Touche l'écran pour stopper",
  color: '#00f5d4',
  duration: 4,
  init() {
    let done = false;
    const barW = 460,
      barH = 30;
    const zoneW = Math.max(85, 140 / state.speed);
    const barX = (W - barW) / 2;
    const barTopInGame = GAME_H / 2 - 80;

    const track = makeDiv('', {
      position: 'absolute', left: px(barX), top: '50%', transform: 'translateY(-80px)', width: px(barW),
      height: px(barH), background: 'rgba(255,255,255,0.06)', borderRadius: '100px',
    });
    const zone = makeDiv('', {
      position: 'absolute', top: '0', height: '100%', left: px(barW / 2 - zoneW / 2), width: px(zoneW),
      background: 'rgba(0,245,212,0.4)', border: '2px solid #00f5d4', borderRadius: '100px',
      boxShadow: '0 0 16px rgba(0,245,212,0.5)',
    });

    track.appendChild(zone);
    gameArea.appendChild(track);

    const cursor = makeDiv('', {
      position: 'absolute', width: '32px', height: '32px', background: 'none', boxShadow: 'none',
      top: px(barTopInGame + barH / 2 - 16), left: px(barX - 16),
    });
    const eclairImg = makeImg(
      'img/eclair_timingbarre.png',
      'width:32px;height:32px;image-rendering:pixelated;display:block;pointer-events:none;'
    );
    cursor.appendChild(eclairImg);
    gameArea.appendChild(cursor);

    const pressBtn = makeDiv('timing-press-btn', {
      width: '120px', height: '80px', background: 'linear-gradient(135deg,#00f5d4,#a259ff)', left: '50%',
      top: '50%', transform: 'translate(-50%, 30px)', fontSize: '20px', borderRadius: '16px', fontFamily: FONT,
      color: 'white', pointerEvents: 'all', cursor: 'pointer', border: 'none', display: 'flex',
      alignItems: 'center', justifyContent: 'center', boxShadow: '0 6px 0 rgba(0,0,0,0.3)',
    });
    pressBtn.textContent = '⚡ STOP !';
    uiLayer.appendChild(pressBtn);

    let curPos = 0,
      dir = 1,
      speed = 160 + (state.speed - 1) * 120,
      lastTs;

    function loop(ts) {
      if (!state.active || done) return;
      curPos += dir * speed * frameDt(ts, lastTs);
      lastTs = ts;
      if (curPos >= barW - 32) {
        curPos = barW - 32;
        dir = -1;
      }
      if (curPos <= 0) {
        curPos = 0;
        dir = 1;
      }
      cursor.style.left = px(barX + curPos - 16);
      nextFrame(loop);
    }
    nextFrame(loop);

    function tryStop() {
      if (done || !state.active) return;
      done = true;
      const inZone2 = curPos >= barW / 2 - zoneW / 2 && curPos <= barW / 2 + zoneW / 2;
      eclairImg.style.filter = inZone2 ? 'drop-shadow(0 0 8px #00f5d4)' : 'drop-shadow(0 0 8px red)';
      endMiniGame(inZone2);
    }

    pressBtn.addEventListener('click', tryStop);
    onSpace(tryStop);
  },
});

// Scroll
MINIGAMES.push({
  instruction: 'SCROLLE VERS LE HAUT !',
  touch: 'scroll',
  touchTip: 'Balaye vers le haut, encore et encore',
  color: '#dc3a3a',
  duration: 4,
  init() {
    let done = false;
    const required = Math.round(2000 * state.speed);
    let accumulated = 0;

    const THERMO_W = 90;
    const THERMO_H = 240;
    const TUBE_TOP = Math.round(THERMO_H * 0.04);
    const TUBE_BOTTOM = Math.round(THERMO_H * 0.76);

    const thermoWrap = makeDiv('', {
      position: 'absolute', left: '50%', top: '50%', transform: 'translate(-50%, -62%)', width: px(THERMO_W),
      height: px(THERMO_H), pointerEvents: 'none',
    });
    gameArea.appendChild(thermoWrap);

    const thermoVide = makeImg(
      'img/thermo_vide.png',
      `position:absolute; top:0; left:0; width:${THERMO_W}px; height:${THERMO_H}px; image-rendering:pixelated;`
    );
    thermoWrap.appendChild(thermoVide);

    const thermoPlein = makeImg(
      'img/thermo_plein.png',
      `position:absolute; top:0; left:0; width:${THERMO_W}px; height:${THERMO_H}px; image-rendering:pixelated; clip-path: inset(${TUBE_BOTTOM}px 0 0 0);`
    );
    thermoWrap.appendChild(thermoPlein);

    const arrowHint = makeDiv('', {
      position: 'absolute', left: '50%', top: '50%', transform: 'translate(-50%, -180px)', fontFamily: FONT,
      fontSize: '28px', color: 'rgba(220,58,58,0.8)', pointerEvents: 'none', whiteSpace: 'nowrap',
      textShadow: '0 0 12px rgba(220,58,58,0.5)',
    });
    arrowHint.textContent = 'Scrolle vers le haut !';
    uiLayer.appendChild(arrowHint);

    const pctLabel = makeDiv('', {
      position: 'absolute', left: '50%', top: '50%', transform: 'translate(-50%, 90px)', fontFamily: FONT,
      fontSize: '32px', color: '#dc3a3a', textShadow: '0 0 16px rgba(220,58,58,0.6)', pointerEvents: 'none',
      whiteSpace: 'nowrap',
    });
    pctLabel.textContent = '0%';
    uiLayer.appendChild(pctLabel);

    addHint('🖱️ Molette vers le haut uniquement', 20, 13);

    function onWheel(e) {
      if (done || !state.active) return;
      e.preventDefault();

      if (e.deltaY < 0) {
        accumulated += Math.abs(e.deltaY);
      } else {
        // vers le bas : la jauge redescend
        accumulated = Math.max(0, accumulated - Math.abs(e.deltaY) * 1.5);
      }

      const pct = Math.min(1, accumulated / required);
      const clipTop = Math.round(TUBE_BOTTOM - pct * (TUBE_BOTTOM - TUBE_TOP));
      thermoPlein.style.clipPath = `inset(${clipTop}px 0 0 0)`;

      pctLabel.textContent = Math.round(pct * 100) + '%';
      if (pct > 0.75) {
        pctLabel.style.color = '#ff3cac';
        pctLabel.style.textShadow = '0 0 16px rgba(255,60,172,0.7)';
        arrowHint.style.color = '#ff3cac';
      } else if (pct > 0.4) {
        pctLabel.style.color = '#ff6b35';
        pctLabel.style.textShadow = '0 0 16px rgba(255,107,53,0.6)';
        arrowHint.style.color = '#ff6b35';
      }

      if (pct >= 1) {
        thermoPlein.style.animation = 'thermoPulse 0.4s ease-in-out 3';
        done = true;
        endMiniGame(true);
      }
    }

    on(wrapperEl, 'wheel', onWheel, { passive: false });
  },
});

// Bonneteau
MINIGAMES.push({
  instruction: 'SUIS LA BALLE !',
  color: '#ffe000',
  duration: 999,
  init() {
    let done = false;
    const CUP_W = 100,
      CUP_H = 110;
    const baseY = GAME_H / 2 - CUP_H / 2 + 40;

    const positions = [120, 290, 460];
    // quel gobelet est à quelle place, et inversement
    const cupAtSlot = [0, 1, 2];
    const slotOfCup = [0, 1, 2];
    // la balle commence sous le gobelet du milieu
    let ballCup = 1;
    let clickable = false;

    const cups = [0, 1, 2].map(i => {
      const el = makeDiv('', {
        position: 'absolute', width: px(CUP_W), height: px(CUP_H), left: px(positions[i] - CUP_W / 2),
        top: px(baseY), cursor: 'pointer',
        transition: 'top 0.25s cubic-bezier(0.34,1.56,0.64,1), left 0.4s cubic-bezier(0.25,0.46,0.45,0.94)',
        background: 'none', border: 'none',
      });
      const cupImg = makeImg(
        'img/gobelet.png',
        `width:${CUP_W}px;height:${CUP_H}px;image-rendering:pixelated;display:block;pointer-events:none;filter:drop-shadow(0 4px 8px rgba(0,0,0,0.5));`
      );
      el.appendChild(cupImg);
      uiLayer.appendChild(el);
      return el;
    });

    const ball = makeDiv('', {
      position: 'absolute', width: '36px', height: '36px', left: px(positions[slotOfCup[ballCup]] - 18),
      top: px(baseY + CUP_H - 18), transition: 'opacity 0.2s, left 0.4s', background: 'none',
    });
    const ballImg = makeImg(
      'img/balle.png',
      'width:50px;height:50px;image-rendering:pixelated;display:block;pointer-events:none;filter:drop-shadow(0 0 8px rgba(255,60,172,0.7));'
    );
    ball.appendChild(ballImg);
    gameArea.appendChild(ball);

    const statusLabel = makeDiv('', {
      position: 'absolute', top: '22px', left: '50%', transform: 'translateX(-50%)', fontFamily: FONT,
      fontSize: '18px', color: 'rgba(255,255,255,0.6)', pointerEvents: 'none', whiteSpace: 'nowrap',
    });
    statusLabel.textContent = 'Regarde bien...';
    uiLayer.appendChild(statusLabel);

    function swap(slotA, slotB, duration, callback) {
      const cupA = cupAtSlot[slotA];
      const cupB = cupAtSlot[slotB];

      cupAtSlot[slotA] = cupB;
      cupAtSlot[slotB] = cupA;
      slotOfCup[cupA] = slotB;
      slotOfCup[cupB] = slotA;

      cups[cupA].style.left = px(positions[slotB] - CUP_W / 2);
      cups[cupB].style.left = px(positions[slotA] - CUP_W / 2);

      ball.style.left = px(positions[slotOfCup[ballCup]] - 18);

      later(callback || (() => {}), duration);
    }

    async function sequence() {
      await pause(900);
      statusLabel.textContent = '...';

      ball.style.opacity = '0';
      await pause(300);

      const shuffles = 3 + Math.round(state.speed * 2);
      const shuffleDelay = Math.max(280, 500 / state.speed);
      statusLabel.textContent = '👀';

      for (let s = 0; s < shuffles; s++) {
        await pause(shuffleDelay);
        let a = Math.floor(Math.random() * 3);
        let b;
        do {
          b = Math.floor(Math.random() * 3);
        } while (b === a);
        await new Promise(resolve => swap(a, b, shuffleDelay * 0.9, resolve));
      }

      await pause(200);

      transEl.style.pointerEvents = 'none';
      transEl.style.opacity = '0';
      uiLayer.style.pointerEvents = 'all';

      const guessTime = Math.max(2, 4 / state.speed);
      stopTimer();
      startTimer(guessTime, () => {
        if (state.active && !done) endMiniGame(false);
      });

      statusLabel.textContent = 'Où est la balle ? 🤔';
      clickable = true;
      cups.forEach(cup => {
        cup.style.cursor = 'pointer';
        cup.style.filter = 'drop-shadow(0 0 8px rgba(255,224,0,0.4))';
        cup.style.pointerEvents = 'all';
        cup.style.zIndex = '600';
      });
    }

    sequence();

    cups.forEach((cup, cupIdx) => {
      cup.addEventListener('click', () => {
        if (!clickable || done) return;
        done = true;
        clickable = false;

        const isCorrect = cupIdx === ballCup;

        cups.forEach((c, ci) => {
          later(() => {
            c.style.top = px(baseY - 80);
          }, ci * 120);
        });

        ball.style.opacity = '1';
        ball.style.left = px(positions[slotOfCup[ballCup]] - 18);

        cup.style.filter = isCorrect
          ? 'drop-shadow(0 0 20px rgba(0,245,212,0.9))'
          : 'drop-shadow(0 0 20px rgba(255,60,172,0.9))';

        later(() => endMiniGame(isCorrect), 500);
      });
    });
  },
});

// Secoue
MINIGAMES.push({
  instruction: 'SECOUE !',
  touchTip: 'Frotte vite avec le doigt !',
  color: '#ff6b35',
  duration: 4,
  init() {
    let done = false;
    const required = 8000;
    let total = 0;
    let lastX = null,
      lastY = null;

    const stain = makeDiv('', {
      position: 'absolute', left: '50%', top: '48%', transform: 'translate(-50%, -50%)', width: '220px',
      height: '180px', pointerEvents: 'none', transition: 'none', zIndex: '1',
    });
    const stainImg = makeImg(
      'img/tache.png',
      'width:220px;height:180px;image-rendering:pixelated;display:block;pointer-events:none;'
    );
    stain.appendChild(stainImg);
    gameArea.appendChild(stain);

    const sponge = makeDiv('', {
      position: 'absolute', width: '64px', height: '64px', pointerEvents: 'none', zIndex: '10',
      transform: 'translate(-50%, -50%)', left: px(W / 2), top: px(GAME_H / 2),
    });
    const spongeImg = makeImg(
      'img/eponge.png',
      'width:64px;height:64px;image-rendering:pixelated;display:block;pointer-events:none;'
    );
    sponge.appendChild(spongeImg);
    uiLayer.appendChild(sponge);

    gameArea.style.cursor = 'none';
    uiLayer.style.cursor = 'none';

    const track = makeDiv('', {
      position: 'absolute', left: '60px', right: '60px', bottom: '50px', height: '20px',
      background: 'rgba(255,255,255,0.06)', borderRadius: '100px', border: '1px solid rgba(255,255,255,0.1)',
    });
    const fill = makeDiv('', {
      height: '100%', width: '0%', background: 'linear-gradient(90deg, #ff6b35, #ff3cac)',
      borderRadius: '100px', boxShadow: '0 0 10px rgba(255,107,53,0.7)', transition: 'width 0.04s',
    });
    track.appendChild(fill);
    uiLayer.appendChild(track);

    const pctLabel = makeDiv('', {
      position: 'absolute', left: '50%', bottom: '78px', transform: 'translateX(-50%)', fontFamily: FONT,
      fontSize: '22px', color: 'rgba(255,255,255,0.5)', pointerEvents: 'none',
    });
    pctLabel.textContent = '🧽 Frotte !';
    uiLayer.appendChild(pctLabel);

    addHint('🖱️ Bouge vite pour frotter !', 22);

    const particles = [];

    function spawnParticle(x, y) {
      const p = makeDiv('', {
        position: 'absolute', width: '6px', height: '6px', borderRadius: '50%',
        background: `hsl(${20 + Math.random() * 40}, 80%, 65%)`, left: px(x - 3), top: px(y - 3),
        pointerEvents: 'none', opacity: '1',
      });
      gameArea.appendChild(p);
      const angle = Math.random() * Math.PI * 2;
      const speed = 1.5 + Math.random() * 3;
      particles.push({ el: p, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, life: 1 });
    }

    function animLoop() {
      if (!state.active) return;

      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        p.life -= 0.07;
        if (p.life <= 0) {
          p.el.remove();
          particles.splice(i, 1);
          continue;
        }
        const ex = parseFloat(p.el.style.left) + p.vx;
        const ey = parseFloat(p.el.style.top) + p.vy;
        p.el.style.left = px(ex);
        p.el.style.top = px(ey);
        p.el.style.opacity = p.life;
      }

      nextFrame(animLoop);
    }
    nextFrame(animLoop);

    function onMouseMove(e) {
      if (done || !state.active) return;
      const rect = gameArea.getBoundingClientRect();
      const mx = (e.clientX - rect.left) / stageScale;
      const my = (e.clientY - rect.top) / stageScale;

      sponge.style.left = px(mx);
      sponge.style.top = px(my);

      if (lastX !== null) {
        const dx = mx - lastX;
        const dy = my - lastY;
        const dist = Math.hypot(dx, dy);
        const angle = Math.atan2(dy, dx) * (180 / Math.PI);
        spongeImg.style.transform = `rotate(${angle}deg)`;

        total += dist;

        const pct = Math.min(1, total / required);

        const remaining = 1 - pct;
        stainImg.style.opacity = remaining;
        stainImg.style.transform = `scale(${0.3 + remaining * 0.7})`;

        fill.style.width = pct * 100 + '%';
        pctLabel.textContent = dist > 4 ? `🧽 ${Math.round(pct * 100)}%` : '🧽 Frotte !';

        if (dist > 6) {
          spawnParticle(mx, my);
        }

        if (pct >= 1) {
          done = true;
          endMiniGame(true);
        }
      }

      lastX = mx;
      lastY = my;
    }

    on(document, 'mousemove', onMouseMove);
  },
});

// Maintien Zone
MINIGAMES.push({
  instruction: 'RESTE DANS LA ZONE !',
  touch: 'hold',
  touchTip: 'Maintiens = monte | Relâche = descend',
  color: '#a259ff',
  duration: 5,
  init() {
    let done = false;
    const GAUGE_H = 320;
    const GAUGE_W = 60;

    const zoneH = Math.max(60, 120 / state.speed);
    const zoneY = 30 + Math.random() * (GAUGE_H - zoneH - 60);

    let curY = GAUGE_H - 20;

    const timeRequired = 2000;
    let timeInZone = 0;
    let lastTs = null;

    const gaugeEl = makeDiv('', {
      position: 'absolute', left: '50%', top: '50%', transform: 'translate(-50%, -55%)', width: px(GAUGE_W),
      height: px(GAUGE_H), background: 'rgba(255,255,255,0.05)', borderRadius: '100px',
      border: '1px solid rgba(255,255,255,0.1)',
    });

    const zoneEl = makeDiv('', {
      position: 'absolute', left: '0', right: '0', top: px(zoneY), height: px(zoneH),
      background: 'rgba(0,245,212,0.25)', border: '2px solid #00f5d4', borderLeft: 'none', borderRight: 'none',
      boxShadow: 'inset 0 0 12px rgba(0,245,212,0.3)',
    });

    const cursorEl = makeDiv('', {
      position: 'absolute', left: '50%', width: '56px', height: '56px', transform: 'translateX(-50%)',
      background: 'none', boxShadow: 'none', top: px(curY), zIndex: '10',
    });
    const nuageImg = makeImg(
      'img/nuage.png',
      'width:56px;height:56px;image-rendering:pixelated;display:block;pointer-events:none;'
    );
    cursorEl.appendChild(nuageImg);

    const progressTrack = makeDiv('', {
      position: 'absolute', left: '50%', top: '50%', transform: 'translate(40px, -55%)', width: '12px',
      height: px(GAUGE_H), background: 'rgba(255,255,255,0.04)', borderRadius: '100px',
    });
    const progressFill = makeDiv('', {
      position: 'absolute', bottom: '0', left: '0', right: '0', height: '0%', borderRadius: '100px',
      background: 'linear-gradient(0deg, #00f5d4, #a259ff)', boxShadow: '0 0 8px rgba(0,245,212,0.6)',
      transition: 'height 0.05s',
    });
    progressTrack.appendChild(progressFill);

    gaugeEl.appendChild(zoneEl);
    gaugeEl.appendChild(cursorEl);
    gameArea.appendChild(gaugeEl);
    gameArea.appendChild(progressTrack);

    const hintUp = makeDiv('', {
      position: 'absolute', bottom: '18px', left: '50%', transform: 'translateX(-50%)', fontFamily: FONT,
      fontSize: '14px', color: 'rgba(255,255,255,0.35)', pointerEvents: 'none', whiteSpace: 'nowrap',
    });
    hintUp.textContent = '⬆ ESPACE = monte | Relâche = descend';
    uiLayer.appendChild(hintUp);

    const pctLabel = makeDiv('', {
      position: 'absolute', top: '18px', left: '50%', transform: 'translateX(-50%)', fontFamily: FONT,
      fontSize: '22px', color: '#00f5d4', textShadow: '0 0 12px rgba(0,245,212,0.6)', pointerEvents: 'none',
    });
    pctLabel.textContent = '0%';
    uiLayer.appendChild(pctLabel);

    const gravity = 120 * state.speed;
    const lift = 200 * state.speed;

    function loop(ts) {
      if (!state.active || done) return;
      const dt = lastTs ? Math.min((ts - lastTs) / 1000, 0.05) : 0.016;
      lastTs = ts;

      const pressing = keys['Space'] || keys['ArrowUp'];
      curY += pressing ? -lift * dt : gravity * dt;
      curY = Math.max(0, Math.min(GAUGE_H - 56, curY));
      cursorEl.style.top = px(curY);

      const cursorCenter = curY + 28;
      const inZone = cursorCenter >= zoneY && cursorCenter <= zoneY + zoneH;

      nuageImg.style.filter = inZone
        ? 'drop-shadow(0 0 8px rgba(0,245,212,0.9))'
        : 'drop-shadow(0 0 8px rgba(255,60,172,0.7))';

      zoneEl.style.background = inZone ? 'rgba(0,245,212,0.4)' : 'rgba(0,245,212,0.15)';

      if (inZone) {
        timeInZone += dt * 1000 * (1 + state.speed * 0.3);
        const pct = Math.min(1, timeInZone / timeRequired);
        progressFill.style.height = pct * 100 + '%';
        pctLabel.textContent = Math.round(pct * 100) + '%';
        pctLabel.style.color = '#00f5d4';
        if (timeInZone >= timeRequired) {
          done = true;
          endMiniGame(true);
          return;
        }
      } else {
        timeInZone = Math.max(0, timeInZone - dt * 300);
        const pct = Math.min(1, timeInZone / timeRequired);
        progressFill.style.height = pct * 100 + '%';
        pctLabel.textContent = Math.round(pct * 100) + '%';
        pctLabel.style.color = '#ff3cac';
      }

      nextFrame(loop);
    }
    nextFrame(loop);
  },
});

// Arc & Cible
MINIGAMES.push({
  instruction: "TIRE À L'ARC !",
  touch: 'space',
  touchTip: "Touche l'écran quand la cible est alignée",
  color: '#ffe000',
  duration: 5,
  init() {
    let done = false;
    let fired = false;

    const arcX = 80;
    // l'arc doit rester à une hauteur que la cible peut atteindre
    const arcY = 95 + Math.floor(Math.random() * (GAME_H - 190));

    const targetW = 160,
      targetH = 160;
    let targetY = GAME_H / 2 - targetH / 2;
    const targetX = W - 110;
    const targetSpeed = 120 * state.speed;
    let targetDir = 1;

    const bullseyeH = Math.max(16, 30 / state.speed);

    let arrowX = arcX,
      arrowY = arcY;
    let arrowFlying = false;
    const arrowVX = 700;

    const arcImg = makeImg(
      'img/arcavecfleche.png',
      `position:absolute;width:80px;height:auto;image-rendering:pixelated;pointer-events:none;left:${px(arcX - 40)};top:${px(arcY - 60)};`
    );
    gameArea.appendChild(arcImg);

    const cibleImg = makeImg(
      'img/cible.png',
      `position:absolute;width:${targetW}px;height:${targetH}px;image-rendering:pixelated;pointer-events:none;left:${px(targetX)};top:${px(targetY)};`
    );
    gameArea.appendChild(cibleImg);

    const flecheImg = makeImg(
      'img/fleche.png',
      `position:absolute;width:60px;height:auto;image-rendering:pixelated;pointer-events:none;display:none;left:${px(arcX)};top:${px(arcY - 8)};`
    );
    gameArea.appendChild(flecheImg);

    const svg = addSvgLayer();

    const aimLine = makeSVGEl('line', {
      x1: arcX + 40, y1: arcY, x2: targetX, y2: arcY, stroke: 'rgba(255,255,255,0.12)', 'stroke-width': '1',
      'stroke-dasharray': '6,8',
    });
    svg.appendChild(aimLine);

    const fireBtn = makeDiv('timing-press-btn', {
      width: '120px', height: '70px', background: 'linear-gradient(135deg,#ffe000,#ff6b35)', left: '50%',
      bottom: '30px', transform: 'translateX(-50%)', fontSize: '18px', borderRadius: '14px', fontFamily: FONT,
      color: '#000', pointerEvents: 'all', cursor: 'pointer', border: 'none', display: 'flex',
      alignItems: 'center', justifyContent: 'center', boxShadow: '0 6px 0 rgba(0,0,0,0.4)',
    });
    fireBtn.textContent = '🏹 TIRE !';
    uiLayer.appendChild(fireBtn);

    addHint('Espace ou Clic quand la cible est alignée', 12);

    function fire() {
      if (fired || done || !state.active) return;
      fired = true;
      arrowFlying = true;
      arrowX = arcX + 40;
      arrowY = arcY;

      arcImg.src = 'img/arcsansfleche.png';

      flecheImg.style.display = 'block';
      flecheImg.style.left = px(arrowX);
      flecheImg.style.top = px(arrowY - 8);

      aimLine.setAttribute('visibility', 'hidden');

      fireBtn.style.opacity = '0.4';
      fireBtn.style.pointerEvents = 'none';
    }

    fireBtn.addEventListener('click', fire);
    onSpace(fire);

    const bullseyeTop = () => targetY + targetH / 2 - bullseyeH / 2;
    const bullseyeBottom = () => bullseyeTop() + bullseyeH;

    let lastTs = null;
    function loop(ts) {
      if (!state.active || done) return;
      const dt = lastTs ? Math.min((ts - lastTs) / 1000, 0.05) : 0.016;
      lastTs = ts;

      if (!fired) {
        targetY += targetDir * targetSpeed * dt;
        if (targetY < 10) {
          targetY = 10;
          targetDir = 1;
        }
        if (targetY > GAME_H - targetH - 10) {
          targetY = GAME_H - targetH - 10;
          targetDir = -1;
        }
        cibleImg.style.top = px(targetY);
      }

      if (arrowFlying) {
        arrowX += arrowVX * dt;
        flecheImg.style.left = px(arrowX);

        if (arrowX >= targetX && arrowX <= targetX + targetW) {
          arrowFlying = false;
          done = true;
          const hit = arrowY >= bullseyeTop() - 6 && arrowY <= bullseyeBottom() + 6;
          cibleImg.style.filter = hit
            ? 'drop-shadow(0 0 16px rgba(0,245,212,1))'
            : 'drop-shadow(0 0 16px rgba(255,60,172,1))';
          later(() => endMiniGame(hit), 400);
          return;
        }

        if (arrowX > W + 20) {
          arrowFlying = false;
          done = true;
          endMiniGame(false);
          return;
        }
      }

      nextFrame(loop);
    }
    nextFrame(loop);
  },
});

// Attrape la chute
MINIGAMES.push({
  instruction: 'ATTRAPE LES ÉTOILES !',
  color: '#ffe000',
  duration: 5,
  init() {
    let done = false;
    let score = 0;
    const needed = Math.min(4, Math.round(3 * state.speed));
    // jamais deux bombes de suite, sinon c'est perdu d'avance à grande vitesse
    let lastWasBomb = true;
    const items = [];
    let spawnInterval = Math.max(500, 900 / state.speed);
    let lastSpawn = 0;

    const scoreLabel = makeDiv('', {
      position: 'absolute', top: '16px', left: '50%', transform: 'translateX(-50%)', fontFamily: FONT,
      fontSize: '28px', color: '#ffe000', textShadow: '0 0 16px rgba(255,224,0,0.6)', pointerEvents: 'none',
    });
    scoreLabel.textContent = `0 / ${needed}`;
    uiLayer.appendChild(scoreLabel);

    addHint('⭐ = bien  💣 = perdu');

    let lastTs;
    function loop(ts) {
      if (!state.active || done) return;

      const dt = frameDt(ts, lastTs);
      lastTs = ts;

      if (ts - lastSpawn > spawnInterval) {
        lastSpawn = ts;
        const isBomb = !lastWasBomb && Math.random() < 0.5;
        lastWasBomb = isBomb;
        const x = 30 + Math.random() * (W - 60);
        const size = 48;

        const el = makeDiv('', {
          position: 'absolute', width: px(size), height: px(size), left: px(x - size / 2), top: '-60px',
          cursor: 'pointer', pointerEvents: 'all', transition: 'none', display: 'flex', alignItems: 'center',
          justifyContent: 'center',
        });

        const img = document.createElement('img');
        const imgSize = isBomb ? 72 : 48;
        img.src = isBomb ? 'img/bombe.png' : 'img/star.png';
        img.style.cssText = `width:auto;height:${imgSize}px;max-width:${imgSize}px;image-rendering:pixelated;display:block;pointer-events:none;`;
        el.appendChild(img);
        el.dataset.bad = isBomb ? '1' : '0';
        uiLayer.appendChild(el);
        items.push({ el, x, y: -60, vy: 120 + Math.random() * 80 * state.speed });
      }

      for (let i = items.length - 1; i >= 0; i--) {
        const item = items[i];
        item.y += item.vy * dt;
        item.el.style.top = px(item.y);

        if (item.y > GAME_H + 20) {
          item.el.remove();
          items.splice(i, 1);
        }
      }

      nextFrame(loop);
    }
    nextFrame(loop);

    on(uiLayer, 'click', function onClick(e) {
      if (done || !state.active) return;
      const target = e.target.closest('[data-bad]');
      if (!target) return;
      target.style.pointerEvents = 'none';
      target.style.transition = 'transform 0.2s, opacity 0.2s';
      target.style.transform = 'scale(2)';
      target.style.opacity = '0';

      if (target.dataset.bad === '1') {
        done = true;
        endMiniGame(false);
      } else {
        score++;
        scoreLabel.textContent = `${score} / ${needed}`;
        if (score >= needed) {
          done = true;
          endMiniGame(true);
        }
      }
    });
  },
});

// Simon Dit
MINIGAMES.push({
  instruction: 'RÉPÈTE LA SÉQUENCE !',
  color: '#a259ff',
  duration: 999,
  init() {
    let done = false;
    const colors = ['#ff3cac', '#00f5d4', '#ffe000', '#a259ff'];
    const names = ['ethan', 'clement', 'satya', 'maxime'];
    const sequence = [];
    let playerStep = 0;
    let clickable = false;

    const statusLabel = makeDiv('', {
      position: 'absolute', top: '18px', left: '50%', transform: 'translateX(-50%)', fontFamily: FONT,
      fontSize: '16px', color: 'rgba(255,255,255,0.5)', pointerEvents: 'none', whiteSpace: 'nowrap',
    });
    uiLayer.appendChild(statusLabel);

    const btns = names.map((name, i) => {
      const col = i % 2,
        row = Math.floor(i / 2);
      const btn = makeDiv('', {
        position: 'absolute', width: '110px', height: '110px', left: px(160 + col * 130),
        top: px(110 + row * 125), background: colors[i] + '22', border: `3px solid ${colors[i]}66`,
        borderRadius: '16px', display: 'flex', flexDirection: 'column', alignItems: 'center',
        justifyContent: 'center', gap: '6px', cursor: 'pointer', pointerEvents: 'all',
        transition: 'background 0.08s, transform 0.08s, box-shadow 0.08s', boxShadow: `0 4px 0 rgba(0,0,0,0.3)`,
        overflow: 'hidden',
      });

      const photo = makeImg(
        `img/${name}.png`,
        'width:80px;height:80px;border-radius:50%;object-fit:cover;image-rendering:pixelated;display:block;pointer-events:none;border:2px solid rgba(255,255,255,0.2);'
      );

      const label = makeDiv('', {
        fontFamily: FONT, fontSize: '12px', color: 'rgba(255,255,255,0.7)', pointerEvents: 'none',
        textTransform: 'capitalize',
      });
      label.textContent = name;

      btn.appendChild(photo);
      btn.appendChild(label);
      btn.dataset.idx = i;
      uiLayer.appendChild(btn);
      return btn;
    });

    function flash(idx, duration = 300) {
      return new Promise(resolve => {
        btns[idx].style.background = colors[idx] + 'cc';
        btns[idx].style.transform = 'scale(1.08)';
        btns[idx].style.boxShadow = `0 0 24px ${colors[idx]}, 0 4px 0 rgba(0,0,0,0.3)`;
        btns[idx].querySelector('img').style.border = `2px solid ${colors[idx]}`;
        later(() => {
          btns[idx].style.background = colors[idx] + '22';
          btns[idx].style.transform = 'scale(1)';
          btns[idx].style.boxShadow = `0 4px 0 rgba(0,0,0,0.3)`;
          btns[idx].querySelector('img').style.border = '2px solid rgba(255,255,255,0.2)';
          later(resolve, 80);
        }, duration);
      });
    }

    async function showSequence() {
      clickable = false;
      statusLabel.textContent = '👀 Regarde...';
      await pause(400);
      const speed = Math.max(150, 400 / state.speed);
      for (const idx of sequence) {
        await flash(idx, speed);
        await pause(80);
      }
      clickable = true;
      playerStep = 0;
      statusLabel.textContent = '🎮 À toi !';
    }

    async function addAndShow() {
      sequence.push(Math.floor(Math.random() * 4));
      await showSequence();
    }

    (async () => {
      const rounds = Math.max(2, Math.round(2 + state.speed));
      for (let r = 0; r < rounds && !done; r++) {
        await addAndShow();
        await new Promise(resolve => {
          const checkDone = every(() => {
            if (done || playerStep >= sequence.length) {
              clearInterval(checkDone);
              resolve();
            }
          }, 50);
        });
        if (done) return;
        await pause(300);
      }
      if (!done) {
        done = true;
        endMiniGame(true);
      }
    })();

    stopTimer();
    const guessTime = Math.max(5, 10 / state.speed);
    let timerStarted = false;

    btns.forEach(btn => {
      btn.addEventListener('click', () => {
        if (!clickable || done || !state.active) return;
        const idx = parseInt(btn.dataset.idx);

        if (!timerStarted) {
          timerStarted = true;
          startTimer(guessTime, () => {
            if (state.active && !done) endMiniGame(false);
          });
        }

        flash(idx, 150);
        if (idx === sequence[playerStep]) {
          playerStep++;
          if (playerStep >= sequence.length) clickable = false;
        } else {
          done = true;
          endMiniGame(false);
        }
      });
    });
  },
});

// Équilibre
MINIGAMES.push({
  instruction: 'ÉQUILIBRE !',
  touch: 'move',
  touchTip: 'Glisse à gauche / à droite pour incliner la barre',
  color: '#00f5d4',
  duration: 8,
  init() {
    let done = false;
    const platW = 200;
    let ballPos = (Math.random() > 0.5 ? 1 : -1) * 20;
    let ballVel = 0;
    let angle = 0;
    let timeInBalance = 0;
    const needed = 3000;
    const BALL_R = 14;
    const MAX_ANGLE = 0.9;
    const CY = GAME_H / 2;
    let lastTs = null;
    let mouseX = W / 2;

    const svg = addSvgLayer();

    const defs = makeSVGEl('defs', {});
    svg.appendChild(defs);

    const platEl = makeSVGEl('line', {
      stroke: '#a259ff', 'stroke-width': '10', 'stroke-linecap': 'round',
      filter: 'drop-shadow(0 0 8px rgba(162,89,255,0.7))',
    });
    const ballEl = makeSVGEl('image', {
      href: 'img/balle.png', width: BALL_R * 2, height: BALL_R * 2, style: 'image-rendering:pixelated',
    });
    svg.appendChild(platEl);
    svg.appendChild(ballEl);

    const progTrack = makeDiv('', {
      position: 'absolute', left: '80px', right: '80px', bottom: '35px', height: '10px',
      background: 'rgba(255,255,255,0.06)', borderRadius: '100px',
    });
    const progFill = makeDiv('', {
      height: '100%', width: '0%', borderRadius: '100px', background: 'linear-gradient(90deg,#00f5d4,#a259ff)',
      transition: 'width 0.05s',
    });
    progTrack.appendChild(progFill);
    uiLayer.appendChild(progTrack);

    const pctLabel = makeDiv('', {
      position: 'absolute', bottom: '50px', left: '50%', transform: 'translateX(-50%)', fontFamily: FONT,
      fontSize: '16px', color: 'rgba(255,255,255,0.4)', pointerEvents: 'none',
    });
    uiLayer.appendChild(pctLabel);

    addHint('Bouge la souris gauche/droite pour incliner la barre', 18);

    function onMouseMove(e) {
      if (done || !state.active) return;
      const rect = gameArea.getBoundingClientRect();
      mouseX = (e.clientX - rect.left) / stageScale;
    }
    on(gameArea, 'mousemove', onMouseMove);

    function loop(ts) {
      if (!state.active || done) return;
      const dt = lastTs ? Math.min((ts - lastTs) / 1000, 0.05) : 0.016;
      lastTs = ts;

      const targetAngle = ((mouseX - W / 2) / (W / 2)) * MAX_ANGLE;
      angle += (targetAngle - angle) * 18 * dt;

      const g = 700 * state.speed;
      ballVel += Math.sin(angle) * g * dt;
      ballVel *= Math.pow(0.99, dt * 60);
      ballPos += ballVel * dt;

      if (Math.abs(ballPos) > platW / 2 + BALL_R) {
        done = true;
        endMiniGame(false);
        return;
      }

      const cosA = Math.cos(angle),
        sinA = Math.sin(angle);
      platEl.setAttribute('x1', W / 2 - (platW / 2) * cosA);
      platEl.setAttribute('y1', CY - (platW / 2) * sinA);
      platEl.setAttribute('x2', W / 2 + (platW / 2) * cosA);
      platEl.setAttribute('y2', CY + (platW / 2) * sinA);

      ballEl.setAttribute('x', W / 2 + ballPos * cosA + sinA * BALL_R - BALL_R);
      ballEl.setAttribute('y', CY + ballPos * sinA - cosA * BALL_R - BALL_R);

      const balanced = Math.abs(ballPos) < platW * 0.25 && Math.abs(angle) < 0.15;
      if (balanced) {
        timeInBalance += dt * 1000;
        progFill.style.background = 'linear-gradient(90deg,#00f5d4,#a259ff)';
      } else {
        timeInBalance = Math.max(0, timeInBalance - dt * 400);
        progFill.style.background = 'linear-gradient(90deg,#ff6b35,#ff3cac)';
      }
      const pct = Math.min(1, timeInBalance / needed);
      progFill.style.width = pct * 100 + '%';
      pctLabel.textContent = balanced ? `⚖️ ${Math.round(pct * 100)}%` : '😬';

      if (timeInBalance >= needed) {
        done = true;
        endMiniGame(true);
        return;
      }
      nextFrame(loop);
    }
    nextFrame(loop);
  },
});

// Tape la Taupe
MINIGAMES.push({
  instruction: 'TAPE LES TAUPES !',
  color: '#c8860a',
  duration: 5,
  init() {
    let done = false;
    let score = 0;
    const needed = 3;
    const holes = [
      { x: 100, y: 120 },
      { x: 280, y: 100 },
      { x: 460, y: 130 },
      { x: 150, y: 270 },
      { x: 320, y: 250 },
      { x: 490, y: 260 },
      { x: 200, y: 370 },
      { x: 400, y: 360 },
    ];
    const holeSize = 80;
    const activeHoles = new Set();
    let lastSpawn = 0;
    const spawnInterval = Math.max(400, 800 / state.speed);
    const visibleDuration = Math.max(500, 2500 / state.speed);

    const scoreLabel = makeDiv('', {
      position: 'absolute', top: '16px', left: '50%', transform: 'translateX(-50%)', fontFamily: FONT,
      fontSize: '26px', color: '#c8860a', textShadow: '0 0 12px rgba(200,134,10,0.6)', pointerEvents: 'none',
    });
    scoreLabel.textContent = `0 / ${needed}`;
    uiLayer.appendChild(scoreLabel);

    const holeImgs = [];
    holes.forEach(h => {
      const img = makeImg(
        'img/trou.png',
        `position:absolute;width:${holeSize}px;height:${holeSize}px;image-rendering:pixelated;pointer-events:none;left:${px(h.x - holeSize / 2)};top:${px(h.y - holeSize / 2)};`
      );
      gameArea.appendChild(img);
      holeImgs.push(img);
    });

    function loop(ts) {
      if (!state.active || done) return;

      if (ts - lastSpawn > spawnInterval) {
        lastSpawn = ts;
        const available = holes.filter((_, i) => !activeHoles.has(i));
        if (available.length > 0) {
          const idx = holes.indexOf(available[Math.floor(Math.random() * available.length)]);
          activeHoles.add(idx);
          spawnMole(idx);
        }
      }
      nextFrame(loop);
    }

    function spawnMole(idx) {
      holeImgs[idx].src = 'img/trou_taupe.png';
      holeImgs[idx].style.cursor = 'pointer';
      holeImgs[idx].style.pointerEvents = 'all';

      let clicked = false;

      function onClick() {
        if (clicked || done || !state.active) return;
        clicked = true;
        holeImgs[idx].removeEventListener('click', onClick);
        clearTimeout(disappearTimer);

        holeImgs[idx].src = 'img/trou.png';
        holeImgs[idx].style.cursor = 'default';
        holeImgs[idx].style.pointerEvents = 'none';

        holeImgs[idx].style.transform = 'scale(1.3)';
        later(() => {
          holeImgs[idx].style.transform = 'scale(1)';
        }, 150);

        activeHoles.delete(idx);
        score++;
        scoreLabel.textContent = `${score} / ${needed}`;
        if (score >= needed) {
          done = true;
          endMiniGame(true);
        }
      }

      holeImgs[idx].addEventListener('click', onClick);

      const disappearTimer = later(() => {
        if (!clicked) {
          holeImgs[idx].removeEventListener('click', onClick);
          holeImgs[idx].src = 'img/trou.png';
          holeImgs[idx].style.cursor = 'default';
          holeImgs[idx].style.pointerEvents = 'none';
          activeHoles.delete(idx);
        }
      }, visibleDuration);
    }

    nextFrame(loop);
  },
});

// Suis le Chemin
MINIGAMES.push({
  instruction: 'SUIS LE CHEMIN !',
  touchTip: "Pose le doigt sur la souris et trace jusqu'au fromage",
  color: '#ff6b35',
  duration: 6,
  init() {
    let done = false;
    let drawing = false;
    let reached = false;

    const svg = addSvgLayer(true);
    svg.style.cursor = 'crosshair';

    const waypoints = Array.from({ length: 5 }, (_, i) => ({
      x: 60 + i * 115 + Math.random() * 40 - 20,
      y: 80 + Math.random() * 220,
    }));
    // chemin plus large au doigt qu'à la souris
    const pathTolerance = touchMode ? Math.max(30, 42 / state.speed) : Math.max(18, 30 / state.speed);
    const grabRadius = touchMode ? 44 : 20;

    let d = `M ${waypoints[0].x} ${waypoints[0].y}`;
    waypoints.forEach((p, i) => {
      if (i > 0) d += ` L ${p.x} ${p.y}`;
    });

    const guidePath = makeSVGEl('path', {
      d, fill: 'none', stroke: 'rgba(255,255,255,0.12)', 'stroke-width': pathTolerance * 2,
      'stroke-linecap': 'round', 'stroke-linejoin': 'round',
    });
    const guideOutline = makeSVGEl('path', {
      d, fill: 'none', stroke: 'rgba(255,107,53,0.25)', 'stroke-width': '3', 'stroke-linecap': 'round',
      'stroke-linejoin': 'round', 'stroke-dasharray': '8,6',
    });
    svg.appendChild(guidePath);
    svg.appendChild(guideOutline);

    const startImg = makeSVGEl('image', {
      href: 'img/souris.png', x: waypoints[0].x - 20, y: waypoints[0].y - 20, width: 40, height: 40,
      style: 'image-rendering:pixelated', filter: 'drop-shadow(0 0 6px rgba(0,245,212,0.8))',
    });
    const endImg = makeSVGEl('image', {
      href: 'img/fromage.png', x: waypoints[4].x - 20, y: waypoints[4].y - 20, width: 40, height: 40,
      style: 'image-rendering:pixelated', filter: 'drop-shadow(0 0 6px rgba(255,224,0,0.8))',
    });
    svg.appendChild(startImg);
    svg.appendChild(endImg);

    let playerPath = '';
    const playerLine = makeSVGEl('path', {
      fill: 'none', stroke: '#ff6b35', 'stroke-width': '4', 'stroke-linecap': 'round',
      'stroke-linejoin': 'round', opacity: '0.9',
    });
    svg.appendChild(playerLine);

    const dot = makeSVGEl('circle', { r: 8, fill: '#ff6b35', opacity: '0' });
    svg.appendChild(dot);

    addHint("Maintiens le clic sur la souris et trace jusqu'au fromage");

    // distance entre un point et un segment du chemin
    function distToSegment(px, py, ax, ay, bx, by) {
      const dx = bx - ax,
        dy = by - ay;
      const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1)));
      return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
    }
    function onPath(mx, my) {
      let minD = Infinity;
      for (let i = 0; i < waypoints.length - 1; i++) {
        const d = distToSegment(mx, my, waypoints[i].x, waypoints[i].y, waypoints[i + 1].x, waypoints[i + 1].y);
        if (d < minD) minD = d;
      }
      return minD < pathTolerance;
    }

    svg.addEventListener('mousedown', e => {
      if (done || !state.active) return;
      const rect = svg.getBoundingClientRect();
      const mx = (e.clientX - rect.left) / stageScale,
        my = (e.clientY - rect.top) / stageScale;
      if (Math.hypot(mx - waypoints[0].x, my - waypoints[0].y) < grabRadius) {
        drawing = true;
        playerPath = `M ${mx} ${my}`;
        dot.setAttribute('opacity', '1');
      }
    });

    svg.addEventListener('mousemove', e => {
      if (!drawing || done || !state.active) return;
      const rect = svg.getBoundingClientRect();
      const mx = (e.clientX - rect.left) / stageScale,
        my = (e.clientY - rect.top) / stageScale;
      if (!onPath(mx, my)) {
        drawing = false;
        done = true;
        playerLine.setAttribute('stroke', '#ff3cac');
        endMiniGame(false);
        return;
      }
      playerPath += ` L ${mx} ${my}`;
      playerLine.setAttribute('d', playerPath);
      dot.setAttribute('cx', mx);
      dot.setAttribute('cy', my);

      if (Math.hypot(mx - waypoints[4].x, my - waypoints[4].y) < (touchMode ? 30 : 20)) {
        reached = true;
        drawing = false;
        done = true;
        playerLine.setAttribute('stroke', '#00f5d4');
        endMiniGame(true);
      }
    });

    svg.addEventListener('mouseup', () => {
      if (drawing && !reached) {
        drawing = false;
      }
    });
  },
});

// Casse-Briques
MINIGAMES.push({
  instruction: 'Ne fais pas tomber la balle !',
  touch: 'move',
  touchTip: 'Glisse le doigt pour bouger la raquette',
  color: '#ff3cac',
  duration: 7,
  init() {
    let done = false;
    const BALL_R = 8,
      PAD_W = 90,
      PAD_H = 12;
    let padX = W / 2;
    let bx = W / 2,
      by = GAME_H - 80;
    let vx = (2 + Math.random()) * (Math.random() > 0.5 ? 1 : -1) * state.speed * 180;
    let vy = -200 * state.speed;

    const ROWS = 2,
      COLS = 7;
    const brickW = 68,
      brickH = 22,
      gap = 4;
    const startX = (W - (COLS * brickW + (COLS - 1) * gap)) / 2;
    const bricks = [];
    const brickColors = ['rouge', 'bleu'];
    for (let r = 0; r < ROWS; r++)
      for (let c = 0; c < COLS; c++) {
        bricks.push({
          x: startX + c * (brickW + gap),
          y: 30 + r * (brickH + gap),
          alive: true,
          color: brickColors[r % 2],
        });
      }

    const brickImgs = bricks.map(b => {
      const img = makeImg(
        `img/brique_${b.color}.png`,
        `position:absolute;width:${brickW}px;height:${brickH}px;image-rendering:pixelated;pointer-events:none;left:${px(b.x)};top:${px(b.y)};`
      );
      gameArea.appendChild(img);
      return img;
    });

    const svg = addSvgLayer();

    const padEl = makeSVGEl('rect', {
      width: PAD_W, height: PAD_H, rx: 6, fill: '#a259ff', filter: 'drop-shadow(0 0 8px rgba(162,89,255,0.7))',
    });
    svg.appendChild(padEl);

    const balleImg = makeImg(
      'img/balle.png',
      `position:absolute;width:${BALL_R * 3}px;height:${BALL_R * 3}px;image-rendering:pixelated;pointer-events:none;filter:drop-shadow(0 0 6px white);`
    );
    gameArea.appendChild(balleImg);

    function onMouseMove(e) {
      const rect = gameArea.getBoundingClientRect();
      padX = Math.max(PAD_W / 2, Math.min(W - PAD_W / 2, (e.clientX - rect.left) / stageScale));
    }
    on(gameArea, 'mousemove', onMouseMove);

    function onKey(dt) {
      if (keys['ArrowLeft'] || keys['KeyA']) padX = Math.max(PAD_W / 2, padX - 720 * dt);
      if (keys['ArrowRight'] || keys['KeyD']) padX = Math.min(W - PAD_W / 2, padX + 720 * dt);
    }

    let lastTs;
    function loop(ts) {
      if (!state.active || done) return;
      const dt = lastTs ? Math.min((ts - lastTs) / 1000, 0.04) : 0.016;
      lastTs = ts;
      onKey(dt);

      bx += vx * dt;
      by += vy * dt;

      if (bx < BALL_R) {
        bx = BALL_R;
        vx = Math.abs(vx);
      }
      if (bx > W - BALL_R) {
        bx = W - BALL_R;
        vx = -Math.abs(vx);
      }
      if (by < BALL_R) {
        by = BALL_R;
        vy = Math.abs(vy);
      }

      const padY = GAME_H - 50;
      if (by > padY - BALL_R && by < padY + PAD_H && bx > padX - PAD_W / 2 && bx < padX + PAD_W / 2) {
        by = padY - BALL_R;
        vy = -Math.abs(vy);
        vx += (bx - padX) * 2;
      }

      if (by > GAME_H + 20) {
        done = true;
        endMiniGame(false);
        return;
      }

      for (let i = 0; i < bricks.length; i++) {
        const b = bricks[i];
        if (!b.alive) continue;
        if (bx > b.x - BALL_R && bx < b.x + brickW + BALL_R && by > b.y - BALL_R && by < b.y + brickH + BALL_R) {
          b.alive = false;
          brickImgs[i].style.display = 'none';
          vy = -vy;
        }
      }

      padEl.setAttribute('x', padX - PAD_W / 2);
      padEl.setAttribute('y', GAME_H - 50);
      balleImg.style.left = px(bx - BALL_R);
      balleImg.style.top = px(by - BALL_R);

      nextFrame(loop);
    }
    nextFrame(loop);

    later(
      () => {
        if (!done && state.active) {
          done = true;
          endMiniGame(true);
        }
      },
      (7 / state.speed) * 1000 - 200
    );
  },
});

// Trie les Couleurs
MINIGAMES.push({
  instruction: 'TRIE LES COULEURS !',
  color: '#ffe000',
  duration: 6,
  init() {
    let done = false;
    let sorted = 0;
    const colorDefs = [
      { name: 'Rouge', bg: '#ff3333', light: '#ff8888', img: 'ballon_rouge.png' },
      { name: 'Bleu', bg: '#3388ff', light: '#88bbff', img: 'ballon_bleu.png' },
      { name: 'Vert', bg: '#33dd66', light: '#88ffaa', img: 'ballon_vert.png' },
    ];

    const bins = colorDefs.map((c, i) => {
      const bin = makeDiv('', {
        position: 'absolute', width: '100px', height: '70px', left: px(80 + i * 160), bottom: '30px',
        background: c.bg + '22', border: `3px solid ${c.bg}66`, borderRadius: '12px', display: 'flex',
        alignItems: 'center', justifyContent: 'center', fontSize: '24px',
        transition: 'border-color 0.2s, background 0.2s',
      });
      bin.dataset.color = c.name;
      uiLayer.appendChild(bin);
      return bin;
    });

    const allBalls = [...colorDefs, ...colorDefs].sort(() => Math.random() - 0.5).slice(0, 4 + Math.round(state.speed));
    const ballEls = [];

    allBalls.forEach((c, i) => {
      const col = i % 4,
        row = Math.floor(i / 4);
      const ball = makeDiv('', {
        position: 'absolute', width: '52px', height: '52px', borderRadius: '50%', left: px(80 + col * 130),
        top: px(40 + row * 80), cursor: 'pointer', pointerEvents: 'all', transition: 'transform 0.1s',
        display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'none',
      });

      const ballImg = makeImg(
        `img/${c.img}`,
        'width:52px;height:52px;image-rendering:pixelated;display:block;pointer-events:none;'
      );
      ball.appendChild(ballImg);

      ball.dataset.color = c.name;
      uiLayer.appendChild(ball);
      ballEls.push(ball);

      let dragging = false,
        startX,
        startY,
        origLeft,
        origTop;

      ball.addEventListener('mousedown', e => {
        dragging = true;
        startX = e.clientX;
        startY = e.clientY;
        origLeft = parseInt(ball.style.left);
        origTop = parseInt(ball.style.top);
        ball.style.zIndex = '999';
        ball.style.transition = 'none';
        e.preventDefault();
      });

      on(document, 'mousemove', e => {
        if (!dragging || done) return;
        ball.style.left = px(origLeft + (e.clientX - startX) / stageScale);
        ball.style.top = px(origTop + (e.clientY - startY) / stageScale);
      });

      on(document, 'mouseup', e => {
        if (!dragging) return;
        dragging = false;
        if (done || !state.active) return;
        ball.style.zIndex = '';
        ball.style.transition = 'transform 0.1s';

        const bx = parseInt(ball.style.left) + 26;
        const by = parseInt(ball.style.top) + 26;
        let dropped = false;
        bins.forEach(bin => {
          const bl = parseInt(bin.style.left),
            bb = GAME_H - 30 - 70;
          if (bx > bl && bx < bl + 100 && by > bb && by < bb + 70) {
            if (bin.dataset.color === ball.dataset.color) {
              ball.style.pointerEvents = 'none';
              ball.style.opacity = '0';
              ball.style.transform = 'scale(0)';
              bin.style.background = colorDefs.find(c => c.name === ball.dataset.color).bg + '44';
              sorted++;
              if (sorted >= allBalls.length) {
                done = true;
                endMiniGame(true);
              }
            } else {
              done = true;
              endMiniGame(false);
            }
            dropped = true;
          }
        });

        if (!dropped) {
          ball.style.left = px(origLeft);
          ball.style.top = px(origTop);
        }
      });
    });
  },
});

// Esquive Verticale
MINIGAMES.push({
  instruction: 'PASSE PAR LES TROUS !',
  touch: 'move',
  touchTip: 'Glisse le doigt pour bouger',
  color: '#a259ff',
  duration: 6,
  init() {
    let done = false;
    const PLAYER_W = 44,
      PLAYER_H = 52;
    let playerX = W / 2,
      playerY = GAME_H - 60;
    const walls = [];
    let lastSpawn = -9999;
    const spawnInt = Math.max(900, 1400 / state.speed);
    const wallSpeed = 200 * state.speed;
    const holeW = Math.max(60, 110 / state.speed);

    const svg = addSvgLayer();

    const pingImg = makeImg(
      'img/pingouin.png',
      `position:absolute;width:${PLAYER_W}px;height:${PLAYER_H}px;image-rendering:pixelated;pointer-events:none;z-index:10;`
    );
    gameArea.appendChild(pingImg);

    addHint('WASD / Flèches ou Souris pour bouger');

    function onMouseMove(e) {
      const rect = gameArea.getBoundingClientRect();
      playerX = Math.max(PLAYER_W / 2, Math.min(W - PLAYER_W / 2, (e.clientX - rect.left) / stageScale));
    }
    on(gameArea, 'mousemove', onMouseMove);

    let lastTs;

    function loop(ts) {
      if (!state.active || done) return;
      const dt = frameDt(ts, lastTs);
      lastTs = ts;

      if (keys['ArrowLeft'] || keys['KeyA']) playerX = Math.max(PLAYER_W / 2, playerX - 220 * dt);
      if (keys['ArrowRight'] || keys['KeyD']) playerX = Math.min(W - PLAYER_W / 2, playerX + 220 * dt);

      pingImg.style.left = px(playerX - PLAYER_W / 2);
      pingImg.style.top = px(playerY - PLAYER_H / 2);

      if (ts - lastSpawn > spawnInt) {
        lastSpawn = ts;
        const holeX = 20 + Math.random() * (W - holeW - 40);

        const el1 = makeSVGEl('rect', {
          x: 0, y: -20, width: holeX, height: 18, fill: '#dd1111',
          filter: 'drop-shadow(0 0 6px rgba(255,0,0,0.8))',
        });
        const el2 = makeSVGEl('rect', {
          x: holeX + holeW, y: -20, width: W - (holeX + holeW), height: 18, fill: '#dd1111',
          filter: 'drop-shadow(0 0 6px rgba(255,0,0,0.8))',
        });
        svg.appendChild(el1);
        svg.appendChild(el2);
        walls.push({ y: -20, holeX, els: [el1, el2] });
      }

      for (let i = walls.length - 1; i >= 0; i--) {
        const w = walls[i];
        w.y += wallSpeed * dt;
        w.els.forEach(el => el.setAttribute('y', w.y));

        const wallTop = w.y,
          wallBot = w.y + 18;
        if (playerY - PLAYER_H / 2 < wallBot && playerY + PLAYER_H / 2 > wallTop) {
          const inHole = playerX + PLAYER_W / 2 > w.holeX && playerX - PLAYER_W / 2 < w.holeX + holeW;
          if (!inHole) {
            done = true;
            endMiniGame(false);
            return;
          }
        }

        if (w.y > GAME_H + 20) {
          w.els.forEach(el => el.remove());
          walls.splice(i, 1);
        }
      }

      nextFrame(loop);
    }
    nextFrame(loop);

    later(
      () => {
        if (!done && state.active) {
          done = true;
          endMiniGame(true);
        }
      },
      (6 / state.speed) * 1000 - 200
    );
  },
});

// Bonne Forme
MINIGAMES.push({
  instruction: 'CLIQUE LA MÊME FORME !',
  color: '#00f5d4',
  duration: 4,
  init() {
    let done = false;
    const shapes = [
      { name: 'losange', file: 'img/losange.png' },
      { name: 'heart', file: 'img/heart.png' },
      { name: 'pentagone', file: 'img/pentagone.png' },
      { name: 'diamant', file: 'img/diamant.png' },
      { name: 'carre', file: 'img/carre.png' },
      { name: 'cercle', file: 'img/cercle.png' },
    ];

    const targetIdx = Math.floor(Math.random() * shapes.length);
    const target = shapes[targetIdx];
    const count = Math.min(3 + Math.round(state.speed), 6);

    const modelDiv = makeDiv('', {
      position: 'absolute', top: '70px', left: '50%', transform: 'translateX(-50%)', display: 'flex',
      flexDirection: 'column', alignItems: 'center', gap: '6px', pointerEvents: 'none',
    });
    const modelImg = makeImg(
      target.file,
      'width:50px;height:50px;image-rendering:pixelated;filter:drop-shadow(0 0 12px rgba(0,245,212,0.7));'
    );
    const modelLabel = makeDiv('', { fontSize: '12px', color: 'rgba(255,255,255,0.4)', fontFamily: FONT });
    modelLabel.textContent = '→ trouve celle-ci';
    modelDiv.appendChild(modelImg);
    modelDiv.appendChild(modelLabel);
    uiLayer.appendChild(modelDiv);

    const choices = [targetIdx];
    const used = new Set([targetIdx]);
    while (choices.length < count) {
      const r = Math.floor(Math.random() * shapes.length);
      if (!used.has(r)) {
        used.add(r);
        choices.push(r);
      }
    }
    for (let i = choices.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [choices[i], choices[j]] = [choices[j], choices[i]];
    }

    const cols = Math.ceil(count / 2);
    choices.forEach((si, i) => {
      const col = i % cols,
        row = Math.floor(i / cols);
      const totalW = cols * 90 + (cols - 1) * 20;
      const startX = (W - totalW) / 2;
      const btn = makeDiv('', {
        position: 'absolute', width: '90px', height: '80px', left: px(startX + col * 110),
        top: px(150 + row * 95), background: 'rgba(255,255,255,0.05)',
        border: '2px solid rgba(255,255,255,0.1)', borderRadius: '16px', display: 'flex', alignItems: 'center',
        justifyContent: 'center', cursor: 'pointer', pointerEvents: 'all',
        transition: 'transform 0.1s, background 0.1s',
      });

      const img = makeImg(shapes[si].file, 'width:55px;height:55px;image-rendering:pixelated;pointer-events:none;');
      btn.appendChild(img);

      btn.addEventListener('mouseover', () => {
        btn.style.background = 'rgba(255,255,255,0.12)';
        btn.style.transform = 'scale(1.08)';
      });
      btn.addEventListener('mouseout', () => {
        btn.style.background = 'rgba(255,255,255,0.05)';
        btn.style.transform = 'scale(1)';
      });
      btn.addEventListener('click', () => {
        if (done || !state.active) return;
        done = true;
        endMiniGame(si === targetIdx);
      });
      uiLayer.appendChild(btn);
    });
  },
});

// Compte à Rebours
MINIGAMES.push({
  instruction: 'COMPTE À REBOURS !',
  color: '#ff6b35',
  duration: 5,
  init() {
    let done = false;
    const maxN = Math.min(4 + Math.round(state.speed), 7);
    let next = maxN;
    const positions = [];
    const btnMap = {};

    for (let n = 1; n <= maxN; n++) {
      let x,
        y,
        tries = 0;
      do {
        x = 50 + Math.random() * (W - 100);
        y = 50 + Math.random() * (GAME_H - 100);
        tries++;
      } while (tries < 20 && positions.some(p => Math.hypot(p.x - x, p.y - y) < 80));
      positions.push({ n, x, y });
    }

    positions.forEach(({ n, x, y }) => {
      const btn = makeDiv('', {
        position: 'absolute', width: '64px', height: '64px', background: 'none', border: 'none',
        display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer',
        pointerEvents: 'all', left: px(x - 32), top: px(y - 32), transition: 'all 0.15s',
      });

      const nImg = makeImg(
        `img/rond_${n}.png`,
        `width:64px;height:64px;image-rendering:pixelated;display:block;pointer-events:none;${n === maxN ? 'filter:drop-shadow(0 0 12px rgba(255,107,53,0.9)) brightness(1.3);' : 'opacity:0.7;'}`
      );
      btn.appendChild(nImg);

      btn.id = `countdown_btn_${n}`;
      uiLayer.appendChild(btn);
      btnMap[n] = btn;

      btn.addEventListener('click', () => {
        if (done || !state.active) return;
        if (n === next) {
          btn.style.transform = 'scale(1.4)';
          btn.style.opacity = '0';
          later(() => btn.remove(), 200);
          next--;
          if (next >= 1 && btnMap[next]) {
            const img = btnMap[next].querySelector('img');
            if (img) {
              img.style.filter = 'drop-shadow(0 0 12px rgba(255,107,53,0.9)) brightness(1.3)';
              img.style.opacity = '1';
            }
          }
          if (next === 0) {
            done = true;
            endMiniGame(true);
          }
        } else {
          done = true;
          endMiniGame(false);
        }
      });
    });
  },
});

// Rapide ou Lent
MINIGAMES.push({
  instruction: 'RAPIDE OU LENT ?',
  touch: 'space',
  touchTip: "Touche l'écran pour arrêter",
  color: '#a259ff',
  duration: 5,
  init() {
    let done = false;
    const SUCCESS_MIN = 0.55,
      SUCCESS_MAX = 0.75;
    const isFast = Math.random() < 0.5;

    // soit très rapide, soit très lent
    const speed = isFast ? (0.5 + Math.random() * 0.2) * state.speed : (0.08 + Math.random() * 0.008) * state.speed;

    const modeLabel = makeDiv('', {
      position: 'absolute', top: '22px', left: '50%', transform: 'translateX(-50%)', fontFamily: FONT,
      fontSize: '26px', color: isFast ? '#ff3cac' : '#00f5d4',
      textShadow: isFast ? '0 0 16px rgba(255,60,172,0.9)' : '0 0 16px rgba(0,245,212,0.8)',
      pointerEvents: 'none', whiteSpace: 'nowrap',
    });
    modeLabel.textContent = isFast ? '⚡ ULTRA RAPIDE ⚡' : '🐢 ULTRA LENT...';
    uiLayer.appendChild(modeLabel);

    const track = makeDiv('', {
      position: 'absolute', left: '60px', right: '60px', top: '50%', transform: 'translateY(-30px)',
      height: '36px', background: 'rgba(255,255,255,0.06)', borderRadius: '100px', overflow: 'hidden',
      border: '1px solid rgba(255,255,255,0.1)',
    });

    const zoneEl = makeDiv('', {
      position: 'absolute', top: '0', bottom: '0', left: SUCCESS_MIN * 100 + '%',
      width: (SUCCESS_MAX - SUCCESS_MIN) * 100 + '%', background: 'rgba(0,245,212,0.25)',
      borderLeft: '2px solid #00f5d4', borderRight: '2px solid #00f5d4',
    });

    const fill = makeDiv('', {
      height: '100%', width: '0%',
      background: isFast ? 'linear-gradient(90deg,#ff3cac,#ff6b35)' : 'linear-gradient(90deg,#00f5d4,#a259ff)',
      borderRadius: '100px',
      boxShadow: isFast ? '0 0 14px rgba(255,60,172,0.7)' : '0 0 12px rgba(0,245,212,0.5)',
    });

    track.appendChild(zoneEl);
    track.appendChild(fill);
    uiLayer.appendChild(track);

    const zoneHint = makeDiv('', {
      position: 'absolute', top: '50%', left: 60 + SUCCESS_MIN * (W - 120) + 'px',
      transform: 'translateY(-64px)', fontSize: '11px', color: 'rgba(0,245,212,0.8)', pointerEvents: 'none',
      whiteSpace: 'nowrap',
    });
    zoneHint.textContent = '← ici →';
    uiLayer.appendChild(zoneHint);

    const pressBtn = makeDiv('timing-press-btn', {
      width: '130px', height: '80px',
      background: isFast ? 'linear-gradient(135deg,#ff3cac,#ff6b35)' : 'linear-gradient(135deg,#00f5d4,#a259ff)',
      left: '50%', top: '50%', transform: 'translate(-50%,50px)', fontSize: '18px', borderRadius: '14px',
      fontFamily: FONT, color: 'white', pointerEvents: 'all', cursor: 'pointer', border: 'none',
      display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: '0 6px 0 rgba(0,0,0,0.3)',
    });
    pressBtn.textContent = '⏸ ARRÊTE !';
    uiLayer.appendChild(pressBtn);

    let pct = 0,
      lastTs;
    function loop(ts) {
      if (!state.active || done) return;
      pct = Math.min(1, pct + speed * frameDt(ts, lastTs));
      lastTs = ts;
      fill.style.width = pct * 100 + '%';
      if (pct >= 1) {
        done = true;
        endMiniGame(pct >= SUCCESS_MIN && pct <= SUCCESS_MAX);
        return;
      }
      nextFrame(loop);
    }
    nextFrame(loop);

    function tryStop() {
      if (done || !state.active) return;
      done = true;
      const ok = pct >= SUCCESS_MIN && pct <= SUCCESS_MAX;
      fill.style.background = ok ? '#00f5d4' : '#ff3cac';
      endMiniGame(ok);
    }
    pressBtn.addEventListener('click', tryStop);
    onSpace(tryStop);
  },
});

// Miroir
MINIGAMES.push({
  instruction: 'GUIDE LES JUMEAUX !',
  touch: 'move',
  touchTip: 'Glisse le doigt : les deux bougent en miroir',
  color: '#ff3cac',
  duration: 6,
  init() {
    let done = false;
    let px = W / 2,
      py = GAME_H / 2;
    const R = 18;

    const goalL = { x: 60, y: GAME_H / 2 },
      goalR = { x: W - 60, y: GAME_H / 2 };
    let leftTime = 0,
      rightTime = 0;
    const needed = 1200;

    const svg = addSvgLayer();

    const mirrorLine = makeSVGEl('line', {
      x1: W / 2, y1: 0, x2: W / 2, y2: GAME_H, stroke: 'rgba(255,255,255,0.08)', 'stroke-width': '2',
      'stroke-dasharray': '8,6',
    });
    svg.appendChild(mirrorLine);

    const receptacleL = makeSprite({
      href: 'img/receptacle_cyan.png', width: '64', height: '64', x: goalL.x - 32, y: goalL.y - 32,
    });
    svg.appendChild(receptacleL);

    const receptacleR = makeSprite({
      href: 'img/receptacle_pink.png', width: '64', height: '64', x: goalR.x - 32, y: goalR.y - 32,
    });
    svg.appendChild(receptacleR);

    const playerL = makeSprite({ href: 'img/bullet_cyan.png', width: R * 2, height: R * 2 });
    svg.appendChild(playerL);

    const playerR = makeSprite({ href: 'img/bullet_pink.png', width: R * 2, height: R * 2 });
    svg.appendChild(playerR);

    const progTrack = makeDiv('', {
      position: 'absolute', left: '100px', right: '100px', bottom: '30px', height: '10px',
      background: 'rgba(255,255,255,0.06)', borderRadius: '100px',
    });
    const progFill = makeDiv('', {
      height: '100%', width: '0%', borderRadius: '100px', background: 'linear-gradient(90deg,#00f5d4,#ff3cac)',
      transition: 'width 0.05s',
    });
    progTrack.appendChild(progFill);
    uiLayer.appendChild(progTrack);

    addHint('WASD / Souris — les deux bougent en miroir', 18);

    function onMouseMove(e) {
      if (done || !state.active) return;
      const rect = gameArea.getBoundingClientRect();
      px = Math.max(R, Math.min(W - R, (e.clientX - rect.left) / stageScale));
      py = Math.max(R, Math.min(GAME_H - R, (e.clientY - rect.top) / stageScale));
    }
    on(gameArea, 'mousemove', onMouseMove);

    let lastTs;
    function loop(ts) {
      if (!state.active || done) return;
      const dt = frameDt(ts, lastTs);
      lastTs = ts;
      const spd = 180;
      if (keys['ArrowLeft'] || keys['KeyA']) px = Math.max(R, px - spd * dt);
      if (keys['ArrowRight'] || keys['KeyD']) px = Math.min(W - R, px + spd * dt);
      if (keys['ArrowUp'] || keys['KeyW']) py = Math.max(R, py - spd * dt);
      if (keys['ArrowDown'] || keys['KeyS']) py = Math.min(GAME_H - R, py + spd * dt);

      // le deuxième joueur est le symétrique du premier
      const mirrorX = W - px;

      playerL.setAttribute('x', px - R);
      playerL.setAttribute('y', py - R);
      playerR.setAttribute('x', mirrorX - R);
      playerR.setAttribute('y', py - R);

      const leftOk = Math.hypot(px - goalL.x, py - goalL.y) < 30;
      const rightOk = Math.hypot(mirrorX - goalR.x, py - goalR.y) < 30;

      if (leftOk && rightOk) {
        leftTime += dt * 1000;
        rightTime += dt * 1000;
      } else {
        leftTime = Math.max(0, leftTime - dt * 600);
        rightTime = Math.max(0, rightTime - dt * 600);
      }

      const pct = Math.min(1, leftTime / needed);
      progFill.style.width = pct * 100 + '%';

      receptacleL.style.filter = leftOk
        ? 'drop-shadow(0 0 10px rgba(0,245,212,0.9)) brightness(1.4)'
        : 'brightness(0.8)';
      receptacleR.style.filter = rightOk
        ? 'drop-shadow(0 0 10px rgba(255,60,172,0.9)) brightness(1.4)'
        : 'brightness(0.8)';

      playerL.style.filter = leftOk ? 'drop-shadow(0 0 8px rgba(0,245,212,0.8))' : 'none';
      playerR.style.filter = rightOk ? 'drop-shadow(0 0 8px rgba(255,60,172,0.8))' : 'none';

      if (leftTime >= needed) {
        done = true;
        endMiniGame(true);
        return;
      }
      nextFrame(loop);
    }
    nextFrame(loop);
  },
});

// Piano
MINIGAMES.push({
  instruction: 'JOUE LA MÉLODIE !',
  color: '#ffe000',
  duration: 999,
  init() {
    let done = false;
    const keys2 = ['A', 'Z', 'E', 'R'];
    const keyImgs = ['piano_a', 'piano_z', 'piano_e', 'piano_r'];
    const keyColors = ['#ff3cac', '#00f5d4', '#ffe000', '#a259ff'];
    const seqLen = Math.max(3, Math.round(2 + state.speed));
    const sequence = [];
    let playerIdx = 0,
      clickable = false;

    const keyEls = keys2.map((k, i) => {
      const el = makeDiv('', {
        position: 'absolute', width: '100px', height: '140px', left: px(60 + i * 120), top: '50%',
        transform: 'translateY(-40%)', background: 'none', border: 'none', display: 'flex',
        alignItems: 'center', justifyContent: 'center', cursor: 'pointer', pointerEvents: 'all',
        transition: 'transform 0.08s',
      });

      const img = makeImg(
        `img/${keyImgs[i]}.png`,
        'width:100px;height:140px;image-rendering:pixelated;display:block;pointer-events:none;'
      );
      el.appendChild(img);

      el.dataset.idx = i;
      uiLayer.appendChild(el);
      return el;
    });

    const statusLabel = makeDiv('', {
      position: 'absolute', top: '20px', left: '50%', transform: 'translateX(-50%)', fontFamily: FONT,
      fontSize: '16px', color: 'rgba(255,255,255,0.5)', pointerEvents: 'none', whiteSpace: 'nowrap',
    });
    uiLayer.appendChild(statusLabel);

    function pressKey(idx, duration = 250) {
      return new Promise(resolve => {
        const img = keyEls[idx].querySelector('img');
        keyEls[idx].style.transform = 'translateY(-36%) scale(0.95)';
        if (img) {
          img.style.filter = `brightness(1.8) drop-shadow(0 0 16px ${keyColors[idx]})`;
        }
        later(() => {
          keyEls[idx].style.transform = 'translateY(-40%)';
          if (img) img.style.filter = 'none';
          later(resolve, 60);
        }, duration);
      });
    }

    async function playSequence() {
      clickable = false;
      statusLabel.textContent = '👂 Écoute...';
      await pause(400);
      const speed = Math.max(150, 350 / state.speed);
      for (const idx of sequence) {
        await pressKey(idx, speed);
        await pause(60);
      }
      clickable = true;
      playerIdx = 0;
      statusLabel.textContent = '🎹 À toi !';
      stopTimer();
      startTimer(Math.max(3, 5 / state.speed), () => {
        if (state.active && !done) endMiniGame(false);
      });
    }

    for (let i = 0; i < seqLen; i++) sequence.push(Math.floor(Math.random() * 4));
    playSequence();

    keyEls.forEach(el => {
      el.addEventListener('click', () => {
        if (!clickable || done || !state.active) return;
        const idx = parseInt(el.dataset.idx);
        pressKey(idx, 120);
        if (idx === sequence[playerIdx]) {
          playerIdx++;
          if (playerIdx >= sequence.length) {
            done = true;
            endMiniGame(true);
          }
        } else {
          done = true;
          endMiniGame(false);
        }
      });
    });

    on(document, 'keydown', function kd(e) {
      if (!clickable || done || !state.active) return;
      // e.key donne la lettre tapée, donc ça marche en AZERTY et en QWERTY
      const i = keys2.indexOf(e.key.toUpperCase());
      if (i >= 0 && !e.repeat) keyEls[i].click();
    });
  },
});

// Inflation
MINIGAMES.push({
  instruction: 'GONFLE LE BALLON !',
  color: '#ff6b35',
  duration: 6,
  init() {
    let done = false;
    let size = 30;
    const target = Math.round(100 + Math.random() * 30);
    const maxSize = target + Math.max(10, 20 / state.speed);

    const MIN_DISPLAY = 60;
    const MAX_DISPLAY = 220;

    const balloonImg = makeImg(
      'img/ballon_helium.png',
      `position:absolute; image-rendering:pixelated; pointer-events:none; transition:width 0.08s, height 0.08s, left 0.08s, top 0.08s;`
    );
    gameArea.appendChild(balloonImg);

    function updateBalloonSize() {
      const pct = size / maxSize;
      const displayH = MIN_DISPLAY + pct * (MAX_DISPLAY - MIN_DISPLAY);
      balloonImg.style.height = px(displayH);
      balloonImg.style.width = 'auto';
      nextFrame(() => {
        const w = balloonImg.offsetWidth;
        balloonImg.style.left = px(W / 2 - w / 2);
      });
      balloonImg.style.top = px(GAME_H / 2 - displayH / 2 - 20);
    }
    updateBalloonSize();

    const gaugeTrack = makeDiv('', {
      position: 'absolute', left: '60px', right: '60px', top: '70px', height: '14px',
      background: 'rgba(255,255,255,0.06)', borderRadius: '100px',
    });
    const zoneLeft = (target / maxSize) * 100;
    const zoneWidth = ((maxSize - target) / maxSize) * 100;
    const gaugeZone = makeDiv('', {
      position: 'absolute', top: '0', height: '100%', left: zoneLeft + '%', width: zoneWidth + '%',
      background: 'rgba(0,245,212,0.3)', borderLeft: '2px solid #00f5d4', borderRight: '2px solid #00f5d4',
    });
    const gaugeFill = makeDiv('', {
      height: '100%', width: '0%', background: 'linear-gradient(90deg,#ff6b35,#ff3cac)', borderRadius: '100px',
      transition: 'width 0.08s',
    });
    gaugeTrack.appendChild(gaugeZone);
    gaugeTrack.appendChild(gaugeFill);
    uiLayer.appendChild(gaugeTrack);

    const hint = makeDiv('', {
      position: 'absolute', top: '92px', left: '50%', transform: 'translateX(-50%)', fontSize: '12px',
      color: 'rgba(255,255,255,0.3)', pointerEvents: 'none', whiteSpace: 'nowrap',
    });
    hint.textContent = 'Clique pour gonfler — arrête dans la zone verte !';
    uiLayer.appendChild(hint);

    const btn = makeDiv('click-btn', {
      width: '160px', height: '64px', background: 'linear-gradient(135deg,#ff6b35,#ff3cac)',
      position: 'absolute', left: 'calc(50% - 170px)', bottom: '40px', top: 'auto', transform: 'none',
      fontSize: '20px',
    });
    btn.textContent = '💨 GONFLE';
    btn.style.pointerEvents = 'all';
    uiLayer.appendChild(btn);

    function update() {
      updateBalloonSize();
      gaugeFill.style.width = Math.min(100, (size / maxSize) * 100) + '%';
      gaugeFill.style.background =
        size >= target && size <= maxSize ? '#00f5d4' : 'linear-gradient(90deg,#ff6b35,#ff3cac)';
      const wobble = (Math.random() - 0.5) * 4;
      balloonImg.style.transform = `rotate(${wobble}deg)`;
    }

    btn.addEventListener('click', () => {
      if (done || !state.active) return;
      size += Math.max(2, 8 / state.speed);
      update();
      if (size >= maxSize + 5) {
        done = true;
        balloonImg.style.opacity = '0';
        balloonImg.style.transform = 'scale(1.5)';
        balloonImg.style.transition = 'all 0.15s';
        later(() => endMiniGame(false), 200);
        return;
      }
      if (size >= target && size <= maxSize) {
        gaugeFill.style.background = '#00f5d4';
      }
    });

    const stopBtn = makeDiv('timing-press-btn', {
      width: '160px', height: '64px', background: 'linear-gradient(135deg,#00f5d4,#a259ff)',
      position: 'absolute', left: 'calc(50% + 10px)', bottom: '40px', top: 'auto', transform: 'none',
      fontSize: '16px', borderRadius: '12px', fontFamily: FONT, color: 'white', pointerEvents: 'all',
      cursor: 'pointer', border: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center',
      boxShadow: '0 4px 0 rgba(0,0,0,0.3)',
    });
    stopBtn.textContent = 'STOP !';
    uiLayer.appendChild(stopBtn);
    stopBtn.addEventListener('click', () => {
      if (done || !state.active) return;
      done = true;
      const inZone = size >= target && size <= maxSize;
      stopBtn.style.background = inZone
        ? 'linear-gradient(135deg,#00f5d4,#33dd66)'
        : 'linear-gradient(135deg,#ff3cac,#ff6b35)';
      if (inZone) {
        balloonImg.style.filter = 'drop-shadow(0 0 20px rgba(0,245,212,0.9))';
      }
      later(() => endMiniGame(inZone), 150);
    });
    on(document, 'keydown', function kd(e) {
      if (e.code === 'Space') {
        stopBtn.click();
      }
    });
  },
});

// Clique dans l'ordre
MINIGAMES.push({
  instruction: 'CLIQUE 1, 2, 3... !',
  color: '#00f5d4',
  duration: 5,
  init() {
    let done = false;
    const maxN = Math.min(4 + Math.round(state.speed), 8);
    let nextExpected = 1;
    const placed = [];

    for (let n = 1; n <= maxN; n++) {
      let x,
        y,
        tries = 0,
        ok = false;
      while (tries < 100 && !ok) {
        tries++;
        x = 50 + Math.random() * (W - 100);
        y = 40 + Math.random() * (GAME_H - 80);
        ok = placed.every(p => Math.hypot(p.x - x, p.y - y) > 100);
      }
      placed.push({ x, y });

      const btn = makeDiv('', {
        position: 'absolute', width: '56px', height: '56px', background: 'none', border: 'none',
        display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer',
        pointerEvents: 'all', left: px(x - 28), top: px(y - 28), transition: 'all 0.1s',
      });

      const nImg = makeImg(
        `img/rond_${n}.png`,
        `width:56px;height:56px;image-rendering:pixelated;display:block;pointer-events:none;${n === 1 ? 'filter:drop-shadow(0 0 10px rgba(0,245,212,0.8)) brightness(1.3);' : 'opacity:0.65;'}`
      );
      btn.appendChild(nImg);

      btn.dataset.n = n;
      uiLayer.appendChild(btn);

      btn.addEventListener('click', () => {
        if (done || !state.active) return;
        const nVal = parseInt(btn.dataset.n);
        if (nVal === nextExpected) {
          btn.style.transform = 'scale(1.5)';
          btn.style.opacity = '0';
          later(() => btn.remove(), 200);
          nextExpected++;
          const nextBtn = uiLayer.querySelector(`[data-n="${nextExpected}"]`);
          if (nextBtn) {
            const img = nextBtn.querySelector('img');
            if (img) {
              img.style.filter = 'drop-shadow(0 0 10px rgba(0,245,212,0.8)) brightness(1.3)';
              img.style.opacity = '1';
            }
          }
          if (nextExpected > maxN) {
            done = true;
            endMiniGame(true);
          }
        } else {
          done = true;
          endMiniGame(false);
        }
      });
    }
  },
});

// Labyrinthe Clavier
MINIGAMES.push({
  instruction: 'TROUVE LA SORTIE !',
  touch: 'dpad',
  swipe: true,
  touchTip: 'Flèches ou balayage',
  color: '#a259ff',
  get duration() {
    return Math.max(8, 6 * state.speed);
  },
  init() {
    let done = false;
    const COLS = 9,
      ROWS = 7,
      CELL = 50;
    const OX = (W - COLS * CELL) / 2,
      OY = (GAME_H - ROWS * CELL) / 2;

    const grid = Array.from({ length: ROWS }, () =>
      Array.from({ length: COLS }, () => ({ visited: false, walls: { N: true, S: true, E: true, W: true } }))
    );

    // parcours en profondeur : il y a toujours un chemin jusqu'à la sortie
    function carve(r, c) {
      grid[r][c].visited = true;
      const dirs = [
        ['N', -1, 0],
        ['S', 1, 0],
        ['E', 0, 1],
        ['W', 0, -1],
      ].sort(() => Math.random() - 0.5);
      for (const [d, dr, dc] of dirs) {
        const nr = r + dr,
          nc = c + dc;
        if (nr >= 0 && nr < ROWS && nc >= 0 && nc < COLS && !grid[nr][nc].visited) {
          const opp = { N: 'S', S: 'N', E: 'W', W: 'E' };
          grid[r][c].walls[d] = false;
          grid[nr][nc].walls[opp[d]] = false;
          carve(nr, nc);
        }
      }
    }
    carve(0, 0);

    let pr = 0,
      pc = 0;
    const goalR = ROWS - 1,
      goalC = COLS - 1;

    const svg = addSvgLayer();

    for (let r = 0; r < ROWS; r++)
      for (let c = 0; c < COLS; c++) {
        const x = OX + c * CELL,
          y = OY + r * CELL;
        const cell = grid[r][c];
        const ws = 2,
          wc = 'rgba(162,89,255,0.6)';
        if (cell.walls.N) {
          const l = makeSVGEl('line', { x1: x, y1: y, x2: x + CELL, y2: y, stroke: wc, 'stroke-width': ws });
          svg.appendChild(l);
        }
        if (cell.walls.S) {
          const l = makeSVGEl('line', {
            x1: x, y1: y + CELL, x2: x + CELL, y2: y + CELL, stroke: wc, 'stroke-width': ws,
          });
          svg.appendChild(l);
        }
        if (cell.walls.W) {
          const l = makeSVGEl('line', { x1: x, y1: y, x2: x, y2: y + CELL, stroke: wc, 'stroke-width': ws });
          svg.appendChild(l);
        }
        if (cell.walls.E) {
          const l = makeSVGEl('line', {
            x1: x + CELL, y1: y, x2: x + CELL, y2: y + CELL, stroke: wc, 'stroke-width': ws,
          });
          svg.appendChild(l);
        }
      }

    const goalImg = makeSprite({
      x: OX + goalC * CELL + 1, y: OY + goalR * CELL + 1, width: CELL - 2, height: CELL - 2,
      href: 'img/fromage.png',
    });
    svg.appendChild(goalImg);

    const playerImg2 = makeSprite({ width: CELL - 4, height: CELL - 4, href: 'img/souris.png' });
    svg.appendChild(playerImg2);

    function updatePlayer() {
      playerImg2.setAttribute('x', OX + pc * CELL + 2);
      playerImg2.setAttribute('y', OY + pr * CELL + 2);
    }
    updatePlayer();

    addHint('WASD / Flèches pour naviguer', 14);

    let lastMove = 0;
    function onKey(e) {
      if (done || !state.active) return;
      const now = Date.now();
      if (now - lastMove < 120) return;
      lastMove = now;
      const map = {
        ArrowUp: 'N',
        ArrowDown: 'S',
        ArrowRight: 'E',
        ArrowLeft: 'W',
        KeyW: 'N',
        KeyS: 'S',
        KeyD: 'E',
        KeyA: 'W',
      };
      const dir = map[e.code];
      if (!dir) return;
      if (!grid[pr][pc].walls[dir]) {
        const moves = { N: [-1, 0], S: [1, 0], E: [0, 1], W: [0, -1] };
        const [dr, dc] = moves[dir];
        pr += dr;
        pc += dc;
        updatePlayer();
        if (pr === goalR && pc === goalC) {
          done = true;
          endMiniGame(true);
        }
      }
    }
    on(document, 'keydown', onKey);
  },
});

// Chaud Froid
MINIGAMES.push({
  instruction: "TROUVE L'OBJET CACHÉ !",
  touch: 'move',
  touchTip: 'Glisse le doigt pour déplacer la loupe',
  color: '#ff6b35',
  duration: 6,
  init() {
    let done = false;
    const tx = 80 + Math.random() * (W - 160),
      ty = 60 + Math.random() * (GAME_H - 120);
    let revealed = false;

    const cursor = makeDiv('', {
      position: 'absolute', width: '48px', height: '48px', pointerEvents: 'none',
      transform: 'translate(-50%,-50%)', left: px(W / 2), top: px(GAME_H / 2), zIndex: '10',
    });
    const loupeF = makeImg(
      'img/loupe_froide.png',
      'position:absolute;top:0;left:0;width:48px;height:48px;image-rendering:pixelated;'
    );
    const loupeC = makeImg(
      'img/loupe_chaude.png',
      'position:absolute;top:0;left:0;width:48px;height:48px;image-rendering:pixelated;opacity:0;transition:opacity 0.1s;'
    );
    cursor.appendChild(loupeF);
    cursor.appendChild(loupeC);
    uiLayer.appendChild(cursor);

    const tempLabel = makeDiv('', {
      position: 'absolute', top: '20px', left: '50%', transform: 'translateX(-50%)', fontFamily: FONT,
      fontSize: '22px', color: '#3388ff', pointerEvents: 'none', whiteSpace: 'nowrap',
      textShadow: '0 0 12px #3388ff',
    });
    tempLabel.textContent = '❄️ Froid...';
    uiLayer.appendChild(tempLabel);

    addHint('Déplace la souris pour chercher');

    function onMouseMove(e) {
      if (done || !state.active) return;
      const rect = gameArea.getBoundingClientRect();
      const mx = (e.clientX - rect.left) / stageScale,
        my = (e.clientY - rect.top) / stageScale;
      cursor.style.left = px(mx);
      cursor.style.top = px(my);

      const dist = Math.hypot(mx - tx, my - ty);
      const heat = 1 - Math.min(1, dist / 300);

      const r = Math.round(50 + heat * 205),
        b = Math.round(255 - heat * 225);
      const col = `rgb(${r},${Math.round(50 + heat * 50)},${b})`;
      loupeC.style.opacity = heat;
      cursor.style.filter = `drop-shadow(0 0 ${6 + heat * 16}px ${col})`;

      if (heat > 0.7) {
        tempLabel.textContent = '🔥 Chaud !';
        tempLabel.style.color = '#ff6b35';
      } else if (heat > 0.4) {
        tempLabel.textContent = '😐 Tiède';
        tempLabel.style.color = '#ffe000';
      } else if (heat > 0.2) {
        tempLabel.textContent = '🌡️ Frais...';
        tempLabel.style.color = '#88ccff';
      } else {
        tempLabel.textContent = '❄️ Très froid...';
        tempLabel.style.color = '#3388ff';
      }

      if (dist < 30 && !revealed) {
        revealed = true;
        done = true;
        cursor.textContent = '⭐';
        endMiniGame(true);
      }
    }
    on(gameArea, 'mousemove', onMouseMove);
  },
});

// Coupe le Bon Fil
MINIGAMES.push({
  instruction: 'COUPE LE BON FIL !',
  color: '#ff3cac',
  duration: 4,
  init() {
    let done = false;
    const wireColors = [
      { c: '#ff3333', name: 'Rouge' },
      { c: '#3388ff', name: 'Bleu' },
      { c: '#33dd66', name: 'Vert' },
    ];
    const correct = Math.floor(Math.random() * 3);

    const bombEl = makeDiv('', {
      position: 'absolute', left: '50%', top: '30px', transform: 'translateX(-50%)', fontSize: '64px',
      lineHeight: '1', pointerEvents: 'none',
    });
    bombEl.textContent = '💣';
    gameArea.appendChild(bombEl);

    const clue = makeDiv('', {
      position: 'absolute', top: '110px', left: '50%', transform: 'translateX(-50%)', fontFamily: FONT,
      fontSize: '16px', color: 'rgba(255,255,255,0.5)', pointerEvents: 'none', whiteSpace: 'nowrap',
    });
    const clues = [
      `Coupe celui qui ${['est le plus chaud', 'est le plus froid', 'a la couleur du vomi'][correct]}`,
      `Le fil ${['du sang', 'du ciel', 'de la forêt'][correct]}`,
      `Fil n°${correct + 1}`,
    ];
    clue.textContent = clues[Math.floor(Math.random() * clues.length)];
    uiLayer.appendChild(clue);

    wireColors.forEach((w, i) => {
      const svg = makeSVGEl('svg');
      svg.setAttribute('width', W);
      svg.setAttribute('height', '100');
      svg.style.cssText = `position:absolute;left:0;top:${160 + i * 90}px;cursor:pointer;`;
      gameArea.appendChild(svg);

      const startX = 80 + Math.random() * 40,
        endX = W - 80 - Math.random() * 40;
      const midY = 50 + Math.random() * 20;
      const wireEl = makeSVGEl('path', {
        d: `M ${startX} 50 Q ${W / 2} ${midY} ${endX} 50`, fill: 'none', stroke: w.c, 'stroke-width': '5',
        'stroke-linecap': 'round', filter: `drop-shadow(0 0 6px ${w.c})`,
      });
      const label = makeSVGEl('text', {
        x: W / 2, y: midY - 12, 'text-anchor': 'middle', fill: w.c, 'font-size': '13',
        'font-family': 'Fredoka One, cursive',
      });
      label.textContent = w.name;
      svg.appendChild(wireEl);
      svg.appendChild(label);

      svg.addEventListener('click', () => {
        if (done || !state.active) return;
        done = true;
        if (i === correct) {
          wireEl.setAttribute('stroke-dasharray', '1000');
          wireEl.setAttribute('stroke-dashoffset', '1000');
          wireEl.style.transition = 'stroke-dashoffset 0.2s';
          later(() => wireEl.setAttribute('stroke-dashoffset', '0'), 20);
          endMiniGame(true);
        } else {
          bombEl.textContent = '💥';
          endMiniGame(false);
        }
      });
    });
  },
});

// Gyroscope
MINIGAMES.push({
  instruction: 'STABILISE !',
  touch: 'dpad',
  touchTip: 'Garde la balle au centre avec les flèches',
  color: '#00f5d4',
  duration: 5,
  init() {
    let done = false;
    let dx = 0,
      dy = 0;
    let vx = 0,
      vy = 0;
    let timeOk = 0;
    const needed = 1800;
    const RADIUS = 120;
    const TARGET_SIZE = 320;
    const BALL_SIZE = 24;

    const gyroEl = makeImg(
      'img/gyroscope.png',
      `position:absolute; width:${TARGET_SIZE}px; height:${TARGET_SIZE}px; image-rendering:pixelated; pointer-events:none; z-index:1; left:${px(W / 2 - TARGET_SIZE / 2)}; top:${px(GAME_H / 2 - TARGET_SIZE / 2)};`
    );
    gameArea.appendChild(gyroEl);

    const ballEl = makeImg(
      'img/balle.png',
      `position:absolute; width:${BALL_SIZE}px; height:${BALL_SIZE}px; image-rendering:pixelated; pointer-events:none; z-index:10; left:${px(W / 2 - BALL_SIZE / 2)}; top:${px(GAME_H / 2 - BALL_SIZE / 2)};`
    );
    gameArea.appendChild(ballEl);

    const progTrack = makeDiv('', {
      position: 'absolute', left: '80px', right: '80px', bottom: '36px', height: '10px',
      background: 'rgba(255,255,255,0.06)', borderRadius: '100px',
    });
    const progFill = makeDiv('', {
      height: '100%', width: '0%', borderRadius: '100px', background: 'linear-gradient(90deg,#00f5d4,#a259ff)',
      transition: 'width 0.05s',
    });
    progTrack.appendChild(progFill);
    uiLayer.appendChild(progTrack);

    addHint('WASD / Souris pour centrer la balle', 18);

    let perturbT = 0;
    function perturb(dt) {
      perturbT += dt;
      vx += Math.sin(perturbT * 1.3) * 60 * dt * state.speed;
      vy += Math.cos(perturbT * 0.9) * 60 * dt * state.speed;
    }

    function onMouseMove(e) {
      if (done || !state.active) return;
      const rect = gameArea.getBoundingClientRect();
      const mx = (e.clientX - rect.left) / stageScale - W / 2,
        my = (e.clientY - rect.top) / stageScale - GAME_H / 2;
      vx -= mx * 0.3;
      vy -= my * 0.3;
    }
    on(gameArea, 'mousemove', onMouseMove);

    let lastTs;
    function loop(ts) {
      if (!state.active || done) return;
      const dt = frameDt(ts, lastTs);
      lastTs = ts;

      const spd = 120;
      if (keys['ArrowLeft'] || keys['KeyA']) vx -= spd * dt;
      if (keys['ArrowRight'] || keys['KeyD']) vx += spd * dt;
      if (keys['ArrowUp'] || keys['KeyW']) vy -= spd * dt;
      if (keys['ArrowDown'] || keys['KeyS']) vy += spd * dt;

      perturb(dt);
      dx += vx * dt;
      dy += vy * dt;
      const damp = Math.pow(0.92, dt * 60);
      vx *= damp;
      vy *= damp;

      const dist = Math.hypot(dx, dy);
      if (dist > RADIUS) {
        dx = (dx / dist) * RADIUS;
        dy = (dy / dist) * RADIUS;
        vx = 0;
        vy = 0;
      }

      ballEl.style.left = px(W / 2 + dx - BALL_SIZE / 2);
      ballEl.style.top = px(GAME_H / 2 + dy - BALL_SIZE / 2);

      const inCenter = dist < 30;

      ballEl.style.filter = inCenter ? 'drop-shadow(0 0 8px rgba(0,245,212,0.9)) brightness(1.3)' : 'none';
      gyroEl.style.filter = inCenter ? 'brightness(1.2)' : 'none';

      if (inCenter) {
        timeOk += dt * 1000;
        progFill.style.background = 'linear-gradient(90deg,#00f5d4,#a259ff)';
      } else {
        timeOk = Math.max(0, timeOk - dt * 400);
        progFill.style.background = 'linear-gradient(90deg,#ff6b35,#ff3cac)';
      }
      progFill.style.width = Math.min(100, (timeOk / needed) * 100) + '%';
      if (timeOk >= needed) {
        done = true;
        endMiniGame(true);
        return;
      }
      nextFrame(loop);
    }
    nextFrame(loop);
  },
});
// Attrape l'Éclair
MINIGAMES.push({
  instruction: "ATTRAPE L'ÉCLAIR !",
  color: '#ffe000',
  duration: 4,
  init() {
    let done = false;
    const flashes = Math.max(2, Math.round(state.speed * 1.5));
    let current = 0;

    const hint = addHint(`Clique sur l'éclair ! (0/${flashes})`);

    function spawnFlash() {
      if (!state.active || done) return;
      const size = Math.max(40, 70 / state.speed);
      const x = size / 2 + Math.random() * (W - size);
      const y = size / 2 + Math.random() * (GAME_H - size - 40);

      const el = makeDiv('', {
        position: 'absolute', width: px(size), height: px(size), left: px(x - size / 2), top: px(y - size / 2),
        cursor: 'pointer', pointerEvents: 'all', zIndex: '10', animation: 'flashPop 0.15s ease-out',
      });

      const img = makeImg(
        'img/eclair_timingbarre.png',
        `width:${size}px;height:${size}px;image-rendering:pixelated;display:block;pointer-events:none;filter:drop-shadow(0 0 10px rgba(255,224,0,0.8));`
      );
      el.appendChild(img);

      uiLayer.appendChild(el);

      const timeout = later(
        () => {
          if (el.parentNode) {
            el.remove();
            spawnFlash();
          }
        },
        Math.max(400, 800 / state.speed)
      );

      el.addEventListener('click', () => {
        if (done || !state.active) return;
        clearTimeout(timeout);
        el.style.transform = 'scale(2)';
        el.style.opacity = '0';
        el.style.transition = 'all 0.15s';
        later(() => el.remove(), 150);
        current++;
        hint.textContent = `${current}/${flashes}`;
        if (current >= flashes) {
          done = true;
          endMiniGame(true);
        } else spawnFlash();
      });
    }

    spawnFlash();
  },
});
// Connecte les Points
MINIGAMES.push({
  instruction: 'RELIE LES PAIRES !',
  color: '#00f5d4',
  duration: 8,
  init() {
    let done = false;
    const pairs = Math.min(2 + Math.round(state.speed * 0.5), 3);
    const bulletImgs = ['bullet_jaune.png', 'bullet_cyan.png', 'bullet_pink.png'];
    const colors = ['#ffe000', '#00f5d4', '#ff3cac'];
    const points = [];
    const connections = new Map();
    let dragging = null;
    let tempLine = null;

    const svg = addSvgLayer(true);

    const used = [];
    for (let p = 0; p < pairs; p++) {
      for (let side = 0; side < 2; side++) {
        let x,
          y,
          tries = 0;
        do {
          x = 60 + Math.random() * (W - 120);
          y = 60 + Math.random() * (GAME_H - 120);
          tries++;
        } while (tries < 30 && used.some(u => Math.hypot(u.x - x, u.y - y) < 60));
        used.push({ x, y });
        points.push({ x, y, colorIdx: p, id: points.length });
      }
    }

    tempLine = makeSVGEl('line', {
      stroke: 'white', 'stroke-width': '3', 'stroke-dasharray': '6,4', opacity: '0', 'stroke-linecap': 'round',
    });
    svg.appendChild(tempLine);

    points.forEach(pt => {
      const SIZE = 36;
      const img = makeSVGEl('image', {
        href: `img/${bulletImgs[pt.colorIdx]}`, x: pt.x - SIZE / 2, y: pt.y - SIZE / 2, width: SIZE,
        height: SIZE, style: 'image-rendering:pixelated; cursor:pointer;',
        filter: `drop-shadow(0 0 8px ${colors[pt.colorIdx]})`,
      });
      img.dataset.id = pt.id;
      svg.appendChild(img);
      pt.el = img;
    });

    const getPointFromEvent = e => {
      const rect = svg.getBoundingClientRect();
      const mx = (e.clientX - rect.left) / stageScale;
      const my = (e.clientY - rect.top) / stageScale;
      const d = p => Math.hypot(p.x - mx, p.y - my);
      const nearest = points.reduce((a, b) => (d(a) <= d(b) ? a : b));
      return d(nearest) <= (touchMode ? 44 : 22) ? nearest : undefined;
    };

    svg.addEventListener('mousedown', e => {
      const pt = getPointFromEvent(e);
      if (!pt) return;
      dragging = pt;
      tempLine.setAttribute('x1', dragging.x);
      tempLine.setAttribute('y1', dragging.y);
      tempLine.setAttribute('x2', dragging.x);
      tempLine.setAttribute('y2', dragging.y);
      tempLine.setAttribute('stroke', colors[dragging.colorIdx]);
      tempLine.setAttribute('opacity', '0.6');
    });

    svg.addEventListener('mousemove', e => {
      if (!dragging) return;
      const rect = svg.getBoundingClientRect();
      tempLine.setAttribute('x2', (e.clientX - rect.left) / stageScale);
      tempLine.setAttribute('y2', (e.clientY - rect.top) / stageScale);
    });

    svg.addEventListener('mouseup', e => {
      if (!dragging || done) return;
      const dest = getPointFromEvent(e);
      if (
        dest &&
        dest !== dragging &&
        dest.colorIdx === dragging.colorIdx &&
        !connections.has(dragging.id) &&
        !connections.has(dest.id)
      ) {
        const line = makeSVGEl('line', {
          x1: dragging.x, y1: dragging.y, x2: dest.x, y2: dest.y, stroke: colors[dragging.colorIdx],
          'stroke-width': '5', 'stroke-linecap': 'round', opacity: '0.8',
        });
        svg.insertBefore(line, tempLine);
        connections.set(dragging.id, dest.id);
        connections.set(dest.id, dragging.id);
        if (connections.size >= pairs * 2) {
          done = true;
          endMiniGame(true);
        }
      }
      tempLine.setAttribute('opacity', '0');
      dragging = null;
    });

    addHint('Glisse pour relier les points de même couleur');
  },
});

// Éteins les Lumières
MINIGAMES.push({
  instruction: 'ÉTEINS TOUT !',
  color: '#ffe000',
  duration: 10,
  init() {
    let done = false;
    const SIZE = 4;
    const CELL = 75;
    const GAP = 20;
    const OX = (W - (SIZE * CELL + (SIZE - 1) * GAP)) / 2;
    const OY = (GAME_H - (SIZE * CELL + (SIZE - 1) * GAP)) / 2 - 20;

    // on part d'une grille éteinte et on simule des clics, donc elle est toujours faisable
    let grid = Array.from({ length: SIZE }, () => Array(SIZE).fill(0));
    for (let k = 0; k < 3 + Math.round(state.speed * 2); k++) {
      const r = Math.floor(Math.random() * SIZE),
        c = Math.floor(Math.random() * SIZE);
      [
        [0, 0],
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ].forEach(([dr, dc]) => {
        const nr = r + dr,
          nc = c + dc;
        if (nr >= 0 && nr < SIZE && nc >= 0 && nc < SIZE) grid[nr][nc] ^= 1;
      });
    }
    if (grid.every(row => row.every(c => c === 0))) grid[0][0] = 1;

    const cellEls = [];

    grid.forEach((row, r) => {
      row.forEach((val, c) => {
        const el = makeImg(
          val ? 'img/ampoule_allumee.png' : 'img/ampoule_eteinte.png',
          `position:absolute;width:${CELL}px;height:auto;image-rendering:pixelated;cursor:pointer;pointer-events:all;left:${OX + c * (CELL + GAP)}px;top:${OY + r * (CELL + GAP)}px;transition:transform 0.1s;`
        );
        uiLayer.appendChild(el);
        cellEls.push(el);

        el.addEventListener('click', () => {
          if (done || !state.active) return;
          [
            [0, 0],
            [1, 0],
            [-1, 0],
            [0, 1],
            [0, -1],
          ].forEach(([dr, dc]) => {
            const nr = r + dr,
              nc = c + dc;
            if (nr >= 0 && nr < SIZE && nc >= 0 && nc < SIZE) {
              grid[nr][nc] ^= 1;
              const idx = nr * SIZE + nc;
              cellEls[idx].src = grid[nr][nc] ? 'img/ampoule_allumee.png' : 'img/ampoule_eteinte.png';
            }
          });
          if (grid.every(row => row.every(c => c === 0))) {
            done = true;
            state.score += Math.round(350 * state.speed);
            updateHUD();
            endMiniGame(true);
          }
        });
      });
    });

    addHint('Cliquer inverse la case et ses voisines');
  },
});

// Snake Micro
MINIGAMES.push({
  instruction: 'MANGE LES POMMES !',
  touch: 'dpad',
  swipe: true,
  touchTip: 'Flèches ou balayage',
  color: '#33dd66',
  duration: 8,
  init() {
    let done = false;
    const CELL = 30,
      COLS = 18,
      ROWS = 13;
    const OX = (W - COLS * CELL) / 2,
      OY = (GAME_H - ROWS * CELL) / 2;
    const needed = Math.min(2 + Math.round(state.speed), 5);

    let snake = [
      { x: 8, y: 6 },
      { x: 7, y: 6 },
      { x: 6, y: 6 },
    ];
    let dir = { x: 1, y: 0 };
    let nextDir = { x: 1, y: 0 };
    let apple = null;
    let score = 0;

    const svg = addSvgLayer();

    for (let r = 0; r < ROWS; r++)
      for (let c = 0; c < COLS; c++) {
        if ((r + c) % 2 === 0) {
          const el = makeSVGEl('rect', {
            x: OX + c * CELL, y: OY + r * CELL, width: CELL, height: CELL, fill: 'rgba(255,255,255,0.02)',
          });
          svg.appendChild(el);
        }
      }

    const appleEl = makeSprite({ width: CELL, height: CELL, href: 'img/pomme.png' });
    svg.appendChild(appleEl);

    const scoreEl = makeDiv('', {
      position: 'absolute', top: '16px', left: '50%', transform: 'translateX(-50%)', fontFamily: FONT,
      fontSize: '22px', color: '#33dd66', textShadow: '0 0 12px rgba(51,221,102,0.6)', pointerEvents: 'none',
    });
    scoreEl.textContent = `0/${needed}`;
    uiLayer.appendChild(scoreEl);

    addHint('Flèches ou WASD');

    const snakeEls = [];

    function getRotation(dx, dy) {
      if (dx === 1 && dy === 0) return 90;
      if (dx === -1 && dy === 0) return -90;
      if (dx === 0 && dy === 1) return 180;
      return 0;
    }

    function getCorpsRotation(seg, prev) {
      const dx = seg.x - prev.x;
      const dy = seg.y - prev.y;
      if (dx === 1 && dy === 0) return 90;
      if (dx === -1 && dy === 0) return -90;
      if (dx === 0 && dy === 1) return 180;
      return 0;
    }

    function spawnApple() {
      let ax, ay;
      do {
        ax = Math.floor(Math.random() * COLS);
        ay = Math.floor(Math.random() * ROWS);
      } while (snake.some(s => s.x === ax && s.y === ay));
      apple = { x: ax, y: ay };
      appleEl.setAttribute('x', OX + ax * CELL);
      appleEl.setAttribute('y', OY + ay * CELL);
    }
    spawnApple();

    function render() {
      snakeEls.forEach(e => e.remove());
      snakeEls.length = 0;

      snake.forEach((seg, i) => {
        const cx = OX + seg.x * CELL + CELL / 2;
        const cy = OY + seg.y * CELL + CELL / 2;

        const imgEl = makeSprite({ width: CELL, height: CELL });

        let rotation = 0;

        if (i === 0) {
          imgEl.setAttribute('href', 'img/snake_head.png');
          rotation = getRotation(dir.x, dir.y);
        } else {
          imgEl.setAttribute('href', 'img/snake_corps.png');
          rotation = getCorpsRotation(seg, snake[i - 1]);
        }

        imgEl.setAttribute('x', OX + seg.x * CELL);
        imgEl.setAttribute('y', OY + seg.y * CELL);
        imgEl.setAttribute('transform', `rotate(${rotation}, ${cx}, ${cy})`);

        svg.insertBefore(imgEl, appleEl);
        snakeEls.push(imgEl);
      });
    }

    const moveInterval = Math.max(80, 200 / state.speed);

    function step() {
      if (!state.active || done) return;
      dir = { ...nextDir };
      const head = { x: (snake[0].x + dir.x + COLS) % COLS, y: (snake[0].y + dir.y + ROWS) % ROWS };

      if (snake.some(s => s.x === head.x && s.y === head.y)) {
        done = true;
        endMiniGame(false);
        return;
      }

      snake.unshift(head);
      if (head.x === apple.x && head.y === apple.y) {
        score++;
        scoreEl.textContent = `${score}/${needed}`;
        if (score >= needed) {
          render();
          done = true;
          endMiniGame(true);
          return;
        }
        spawnApple();
      } else {
        snake.pop();
      }
      render();
    }

    render();
    every(step, moveInterval);

    on(document, 'keydown', function kd(e) {
      const map = {
        ArrowUp: { x: 0, y: -1 },
        ArrowDown: { x: 0, y: 1 },
        ArrowLeft: { x: -1, y: 0 },
        ArrowRight: { x: 1, y: 0 },
        KeyW: { x: 0, y: -1 },
        KeyS: { x: 0, y: 1 },
        KeyA: { x: -1, y: 0 },
        KeyD: { x: 1, y: 0 },
      };
      const d = map[e.code];
      // pas de demi-tour
      if (d && !(d.x === -dir.x && d.y === -dir.y)) nextDir = d;
    });
  },
});

// Dessin Miroir
MINIGAMES.push({
  instruction: 'COMPLÈTE LE MIROIR !',
  touchTip: 'Dessine le miroir côté droit, puis valide',
  color: '#00f5d4',
  duration: 12,
  init() {
    let done = false;
    const MARGIN = 20;
    const LINE = W / 2;
    const DRAW_W = LINE - MARGIN * 2;
    const DRAW_H = GAME_H - 80;
    const LEFT_X = MARGIN;
    const RIGHT_X = LINE + MARGIN;
    const TOP_Y = 20;

    const SHAPES = [
      {
        name: 'triangle',
        pts: [
          [0.2, 0.8],
          [0.5, 0.1],
          [0.8, 0.8],
          [0.2, 0.8],
        ],
      },
      {
        name: 'L',
        pts: [
          [0.25, 0.15],
          [0.25, 0.85],
          [0.75, 0.85],
        ],
      },
      {
        name: 'zigzag',
        pts: [
          [0.1, 0.2],
          [0.4, 0.8],
          [0.6, 0.2],
          [0.9, 0.8],
        ],
      },
      {
        name: 'escalier',
        pts: [
          [0.15, 0.8],
          [0.15, 0.5],
          [0.45, 0.5],
          [0.45, 0.25],
          [0.8, 0.25],
        ],
      },
      {
        name: 'fleche',
        pts: [
          [0.1, 0.5],
          [0.6, 0.5],
          [0.6, 0.2],
          [0.9, 0.5],
          [0.6, 0.8],
          [0.6, 0.5],
        ],
      },
      {
        name: 'U',
        pts: [
          [0.2, 0.15],
          [0.2, 0.75],
          [0.5, 0.9],
          [0.8, 0.75],
          [0.8, 0.15],
        ],
      },
      {
        name: 'N',
        pts: [
          [0.2, 0.8],
          [0.2, 0.15],
          [0.7, 0.8],
          [0.7, 0.15],
        ],
      },
      {
        name: 'croix',
        pts: [
          [0.5, 0.1],
          [0.5, 0.9],
          [0.5, 0.5],
          [0.1, 0.5],
          [0.9, 0.5],
        ],
      },
    ];

    const shape = SHAPES[Math.floor(Math.random() * SHAPES.length)];

    function toLeftSVG(px, py) {
      return { x: LEFT_X + px * DRAW_W, y: TOP_Y + py * DRAW_H };
    }

    function toRightSVG(px, py) {
      return { x: RIGHT_X + (1 - px) * DRAW_W, y: TOP_Y + py * DRAW_H };
    }

    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = GAME_H;
    canvas.style.cssText = `position:absolute;top:0;left:0;cursor:crosshair;`;
    gameArea.appendChild(canvas);
    const ctx = canvas.getContext('2d');

    const svg = addSvgLayer();

    const leftBg = makeSVGEl('rect', {
      x: LEFT_X - 2, y: TOP_Y - 2, width: DRAW_W + 4, height: DRAW_H + 4, fill: 'rgba(0,245,212,0.04)', rx: 8,
      stroke: 'rgba(0,245,212,0.15)', 'stroke-width': '1',
    });
    const rightBg = makeSVGEl('rect', {
      x: RIGHT_X - 2, y: TOP_Y - 2, width: DRAW_W + 4, height: DRAW_H + 4, fill: 'rgba(255,255,255,0.03)',
      rx: 8, stroke: 'rgba(255,255,255,0.1)', 'stroke-width': '1',
    });
    svg.appendChild(leftBg);
    svg.appendChild(rightBg);

    const mirrorLine = makeSVGEl('line', {
      x1: LINE, y1: 0, x2: LINE, y2: GAME_H, stroke: 'rgba(255,255,255,0.25)', 'stroke-width': '2',
      'stroke-dasharray': '6,5',
    });
    svg.appendChild(mirrorLine);

    const lblLeft = makeSVGEl('text', {
      x: LINE / 2, y: TOP_Y - 6, 'text-anchor': 'middle', fill: 'rgba(0,245,212,0.5)', 'font-size': '12',
      'font-family': 'Fredoka One, cursive',
    });
    const lblRight = makeSVGEl('text', {
      x: LINE + LINE / 2, y: TOP_Y - 6, 'text-anchor': 'middle', fill: 'rgba(255,255,255,0.3)',
      'font-size': '12', 'font-family': 'Fredoka One, cursive',
    });
    lblLeft.textContent = 'MODÈLE';
    lblRight.textContent = 'TON DESSIN';
    svg.appendChild(lblLeft);
    svg.appendChild(lblRight);

    const leftPts = shape.pts.map(([px, py]) => toLeftSVG(px, py));
    const leftD = leftPts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x} ${p.y}`).join(' ');
    const refPath = makeSVGEl('path', {
      d: leftD, fill: 'none', stroke: '#00f5d4', 'stroke-width': '4', 'stroke-linecap': 'round',
      'stroke-linejoin': 'round', filter: 'drop-shadow(0 0 6px rgba(0,245,212,0.7))',
    });
    svg.appendChild(refPath);

    leftPts.forEach(p => {
      const dot = makeSVGEl('circle', { cx: p.x, cy: p.y, r: 5, fill: '#00f5d4', opacity: '0.7' });
      svg.appendChild(dot);
    });

    const rightExpected = shape.pts.map(([px, py]) => toRightSVG(px, py));

    let isDrawing = false;
    let strokes = [];

    function getPos(e) {
      const rect = canvas.getBoundingClientRect();
      return { x: (e.clientX - rect.left) / stageScale, y: (e.clientY - rect.top) / stageScale };
    }

    canvas.addEventListener('mousedown', e => {
      if (done) return;
      const pos = getPos(e);
      if (pos.x < LINE) return;
      isDrawing = true;
      strokes.push([pos]);
      ctx.beginPath();
      ctx.moveTo(pos.x, pos.y);
    });

    canvas.addEventListener('mousemove', e => {
      if (!isDrawing || done) return;
      const pos = getPos(e);
      if (pos.x < LINE) return;
      strokes[strokes.length - 1].push(pos);
      ctx.lineTo(pos.x, pos.y);
      ctx.strokeStyle = '#ff6b35';
      ctx.lineWidth = 4;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.stroke();
    });

    canvas.addEventListener('mouseup', () => {
      isDrawing = false;
    });
    canvas.addEventListener('mouseleave', () => {
      isDrawing = false;
    });

    const resetBtn = makeDiv('', {
      position: 'absolute', left: '20px', bottom: '20px', fontFamily: FONT, fontSize: '14px',
      color: 'rgba(255,255,255,0.4)', background: 'rgba(255,255,255,0.07)',
      border: '1px solid rgba(255,255,255,0.15)', borderRadius: '100px', padding: '7px 18px', cursor: 'pointer',
      pointerEvents: 'all',
    });
    resetBtn.textContent = '↺ Effacer';
    resetBtn.addEventListener('click', () => {
      if (done) return;
      strokes = [];
      ctx.clearRect(LINE, 0, W - LINE, GAME_H);
    });
    uiLayer.appendChild(resetBtn);

    const validateBtn = makeDiv('timing-press-btn', {
      width: '150px', height: '58px', background: 'linear-gradient(135deg,#00f5d4,#a259ff)',
      position: 'absolute', right: '20px', bottom: '20px', left: 'auto', top: 'auto', transform: 'none',
      fontSize: '18px', borderRadius: '14px', fontFamily: FONT, color: 'white', pointerEvents: 'all',
      cursor: 'pointer', border: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center',
      boxShadow: '0 5px 0 rgba(0,0,0,0.35)',
    });
    validateBtn.textContent = '✅ Valider !';
    uiLayer.appendChild(validateBtn);

    function validate() {
      if (done) return;
      if (strokes.reduce((n, s) => n + s.length, 0) < 5) {
        validateBtn.textContent = '✏️ Dessine !';
        later(() => {
          validateBtn.textContent = '✅ Valider !';
        }, 800);
        return;
      }

      const REF_W = Math.floor(DRAW_W),
        REF_H = Math.floor(DRAW_H);
      // on dessine le modèle et le trait du joueur en épais, puis on compare les pixels
      const TOLERANCE = Math.max(18, 28 / state.speed);

      const playerCanvas = document.createElement('canvas');
      playerCanvas.width = REF_W;
      playerCanvas.height = REF_H;
      const pCtx = playerCanvas.getContext('2d');
      pCtx.strokeStyle = 'white';
      pCtx.lineWidth = TOLERANCE;
      pCtx.lineCap = 'round';
      pCtx.lineJoin = 'round';
      strokes.forEach(stroke => {
        pCtx.beginPath();
        pCtx.moveTo(stroke[0].x - RIGHT_X, stroke[0].y - TOP_Y);
        stroke.forEach(p => pCtx.lineTo(p.x - RIGHT_X, p.y - TOP_Y));
        pCtx.stroke();
      });

      const expectedCanvas = document.createElement('canvas');
      expectedCanvas.width = REF_W;
      expectedCanvas.height = REF_H;
      const eCtx = expectedCanvas.getContext('2d');
      eCtx.strokeStyle = 'white';
      eCtx.lineWidth = TOLERANCE;
      eCtx.lineCap = 'round';
      eCtx.lineJoin = 'round';
      const ePts = rightExpected.map(p => ({ x: p.x - RIGHT_X, y: p.y - TOP_Y }));
      if (ePts.length > 1) {
        eCtx.beginPath();
        eCtx.moveTo(ePts[0].x, ePts[0].y);
        ePts.forEach(p => eCtx.lineTo(p.x, p.y));
        eCtx.stroke();
      }

      const pData = pCtx.getImageData(0, 0, REF_W, REF_H).data;
      const eData = eCtx.getImageData(0, 0, REF_W, REF_H).data;

      let coveredExpected = 0;
      let totalExpected = 0;
      let extraPlayer = 0;
      let totalPlayer = 0;

      for (let i = 0; i < pData.length; i += 4) {
        const pAlpha = pData[i + 3] > 128;
        const eAlpha = eData[i + 3] > 128;
        if (eAlpha) totalExpected++;
        if (pAlpha) totalPlayer++;
        if (eAlpha && pAlpha) coveredExpected++;
        if (pAlpha && !eAlpha) extraPlayer++;
      }

      const coverage = totalExpected > 0 ? coveredExpected / totalExpected : 0;
      const precision = totalPlayer > 0 ? 1 - extraPlayer / totalPlayer : 0;
      const score = coverage * 0.6 + precision * 0.4;

      const THRESHOLD = 0.45;

      done = true;

      const revealPath = makeSVGEl('path', {
        d: rightExpected.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x} ${p.y}`).join(' '), fill: 'none',
        stroke: score >= THRESHOLD ? '#00f5d4' : '#ff3cac', 'stroke-width': '3', 'stroke-linecap': 'round',
        'stroke-linejoin': 'round', opacity: '0.7', 'stroke-dasharray': '6,4',
      });
      svg.appendChild(revealPath);

      later(() => endMiniGame(score >= THRESHOLD), 400);
    }

    validateBtn.addEventListener('click', validate);
    on(document, 'keydown', function kd(e) {
      if (e.code === 'Space' && !e.repeat) validate();
    });

    rightExpected.forEach(p => {
      const img = makeSprite({ href: 'img/carre_cyan.png', width: '14', height: '14', x: p.x - 7, y: p.y - 7 });
      img.style.opacity = '0.35';
      svg.appendChild(img);
    });

    const hint = makeDiv('', {
      position: 'absolute', bottom: '16px', left: '50%', transform: 'translateX(-50%)', fontSize: '11px',
      color: 'rgba(255,255,255,0.25)', pointerEvents: 'none', whiteSpace: 'nowrap',
    });
    hint.textContent = 'Dessine le miroir côté droit · ESPACE ou bouton pour valider';
    uiLayer.appendChild(hint);
  },
});

// Whack-a-Color
MINIGAMES.push({
  instruction: "CLIQUE DANS L'ORDRE !",
  color: '#ff3cac',
  duration: 5,
  init() {
    let done = false;
    const colorDefs = [
      { name: 'ROUGE', hex: '#ff3333', img: 'bullet_rouge.png' },
      { name: 'BLEU', hex: '#3388ff', img: 'bullet_bleu.png' },
      { name: 'VERT', hex: '#33dd66', img: 'bullet_vert.png' },
      { name: 'JAUNE', hex: '#ffe000', img: 'bullet_jaune.png' },
      { name: 'VIOLET', hex: '#a259ff', img: 'bullet_violet.png' },
      { name: 'ORANGE', hex: '#ff6b35', img: 'bullet_orange.png' },
    ];

    const seqLen = Math.min(3 + Math.round(state.speed), 5);
    const shuffled = [...colorDefs].sort(() => Math.random() - 0.5);
    const sequence = shuffled.slice(0, seqLen);
    let currentIdx = 0;

    const seqContainer = makeDiv('', {
      position: 'absolute', top: '16px', left: '50%', transform: 'translateX(-50%)', display: 'flex',
      gap: '10px', alignItems: 'center', pointerEvents: 'none',
    });
    uiLayer.appendChild(seqContainer);

    const seqDots = sequence.map((c, i) => {
      const wrap = makeDiv('', {
        width: '36px', height: '36px', display: 'flex', alignItems: 'center', justifyContent: 'center',
        transition: 'transform 0.15s, opacity 0.15s', opacity: i === 0 ? '1' : '0.3',
        transform: i === 0 ? 'scale(1.25)' : 'scale(1)',
        filter: i === 0 ? `drop-shadow(0 0 8px ${c.hex})` : 'none',
      });
      const img = makeImg(
        `img/${c.img}`,
        'width:36px;height:36px;image-rendering:pixelated;display:block;pointer-events:none;'
      );
      wrap.appendChild(img);
      seqContainer.appendChild(wrap);
      return wrap;
    });

    sequence.forEach((_, i) => {
      if (i < sequence.length - 1) {
        const arrow = makeDiv('', {
          fontSize: '14px', color: 'rgba(255,255,255,0.25)', lineHeight: '36px', pointerEvents: 'none',
        });
        arrow.textContent = '→';
        seqContainer.insertBefore(arrow, seqDots[i + 1]);
      }
    });

    const nextLabel = makeDiv('', {
      position: 'absolute', top: '64px', left: '50%', transform: 'translateX(-50%)', fontFamily: FONT,
      fontSize: '20px', color: sequence[0].hex, textShadow: `0 0 12px ${sequence[0].hex}88`,
      pointerEvents: 'none', whiteSpace: 'nowrap', transition: 'color 0.15s',
    });
    nextLabel.textContent = `→ ${sequence[0].name}`;
    uiLayer.appendChild(nextLabel);

    const allColors = [...sequence];
    const distractors = colorDefs.filter(c => !sequence.includes(c));
    const totalCircles = Math.min(6 + Math.round(state.speed), colorDefs.length);
    while (allColors.length < totalCircles && distractors.length > 0) {
      const d = distractors.splice(Math.floor(Math.random() * distractors.length), 1)[0];
      allColors.push(d);
    }
    allColors.sort(() => Math.random() - 0.5);

    const placed = [];
    const circleSize = 64;
    const circles = [];

    allColors.forEach(color => {
      let x,
        y,
        tries = 0;
      do {
        x = circleSize + Math.random() * (W - circleSize * 2);
        y = 100 + Math.random() * (GAME_H - 180);
        tries++;
      } while (tries < 50 && placed.some(p => Math.hypot(p.x - x, p.y - y) < circleSize + 10));
      placed.push({ x, y });

      const el = makeDiv('', {
        position: 'absolute', width: px(circleSize), height: px(circleSize), left: px(x - circleSize / 2),
        top: px(y - circleSize / 2), cursor: 'pointer', pointerEvents: 'all', display: 'flex',
        alignItems: 'center', justifyContent: 'center', background: 'none', border: 'none',
      });

      const bulletImg = makeImg(
        `img/${color.img}`,
        `width:${circleSize}px;height:${circleSize}px;image-rendering:pixelated;display:block;pointer-events:none;filter:drop-shadow(0 0 10px ${color.hex}88);transition:filter 0.1s;`
      );
      el.appendChild(bulletImg);

      let floatRaf;
      let t = Math.random() * Math.PI * 2;
      function floatAnim() {
        if (done) return;
        t += 0.03;
        el.style.transform = `translateY(${Math.sin(t) * 5}px)`;
        floatRaf = nextFrame(floatAnim);
      }
      floatRaf = nextFrame(floatAnim);
      el._stopFloat = () => cancelAnimationFrame(floatRaf);

      el.addEventListener('mouseenter', () => {
        if (!done) bulletImg.style.filter = `drop-shadow(0 0 18px ${color.hex}) brightness(1.2)`;
      });
      el.addEventListener('mouseleave', () => {
        if (!done) bulletImg.style.filter = `drop-shadow(0 0 10px ${color.hex}88)`;
      });

      el.addEventListener('click', () => {
        if (done || !state.active) return;

        if (color === sequence[currentIdx]) {
          el._stopFloat();
          el.style.transition = 'transform 0.2s, opacity 0.2s';
          el.style.transform = 'scale(1.5)';
          el.style.opacity = '0';
          el.style.pointerEvents = 'none';
          later(() => el.remove(), 200);

          seqDots[currentIdx].style.opacity = '0.2';
          seqDots[currentIdx].style.transform = 'scale(0.75)';
          seqDots[currentIdx].style.filter = 'grayscale(1)';

          currentIdx++;

          if (currentIdx >= sequence.length) {
            done = true;
            endMiniGame(true);
            return;
          }

          seqDots[currentIdx].style.opacity = '1';
          seqDots[currentIdx].style.transform = 'scale(1.25)';
          seqDots[currentIdx].style.filter = `drop-shadow(0 0 10px ${sequence[currentIdx].hex})`;

          nextLabel.textContent = `→ ${sequence[currentIdx].name}`;
          nextLabel.style.color = sequence[currentIdx].hex;
          nextLabel.style.textShadow = `0 0 12px ${sequence[currentIdx].hex}88`;
        } else {
          bulletImg.style.filter = 'brightness(0.3) saturate(0)';
          el.style.transition = 'transform 0.15s';
          el.style.transform = 'scale(0.8)';
          later(() => {
            el.style.transform = '';
            bulletImg.style.filter = `drop-shadow(0 0 10px ${color.hex}88)`;
          }, 200);
          done = true;
          endMiniGame(false);
        }
      });

      uiLayer.appendChild(el);
      circles.push(el);
    });

    addHint('Clique les couleurs dans le bon ordre');
  },
});

// Réflexe Direction
MINIGAMES.push({
  instruction: 'BONNE DIRECTION !',
  touch: 'dpad',
  swipe: true,
  touchTip: 'Flèches ou balayage',
  color: '#a259ff',
  duration: 4,
  init() {
    let done = false;
    const rounds = Math.max(2, Math.round(state.speed * 1.5));
    let current = 0;

    const dirs = [
      { label: '←', code: ['ArrowLeft', 'KeyA'], rotation: 180 },
      { label: '→', code: ['ArrowRight', 'KeyD'], rotation: 0 },
      { label: '↑', code: ['ArrowUp', 'KeyW'], rotation: -90 },
      { label: '↓', code: ['ArrowDown', 'KeyS'], rotation: 90 },
    ];

    const ARROW_W = 195,
      ARROW_H = 75;

    let currentDir = null;

    const arrowWrap = makeDiv('', {
      position: 'absolute', left: '50%', top: '44%', width: px(ARROW_W), height: px(ARROW_H),
      marginLeft: px(-ARROW_W / 2), marginTop: px(-ARROW_H / 2), display: 'flex', alignItems: 'center',
      justifyContent: 'center', pointerEvents: 'none', transformOrigin: 'center center',
    });
    const arrowImg = makeImg(
      'img/flechedirectionnelle.png',
      `width:${ARROW_W}px;height:${ARROW_H}px;image-rendering:pixelated;display:block;pointer-events:none;`
    );
    arrowWrap.appendChild(arrowImg);
    uiLayer.appendChild(arrowWrap);

    const scoreEl = makeDiv('', {
      position: 'absolute', top: '20px', left: '50%', transform: 'translateX(-50%)', fontFamily: FONT,
      fontSize: '22px', color: '#a259ff', textShadow: '0 0 12px rgba(162,89,255,0.6)', pointerEvents: 'none',
    });
    scoreEl.textContent = `0/${rounds}`;
    uiLayer.appendChild(scoreEl);

    addHint('Flèches ou WASD');

    function showNext() {
      if (!state.active || done) return;
      currentDir = dirs[Math.floor(Math.random() * dirs.length)];
      arrowWrap.style.opacity = '1';
      arrowWrap.style.transform = `rotate(${currentDir.rotation}deg)`;
      arrowImg.style.filter = 'drop-shadow(0 0 10px rgba(162,89,255,0.8))';
    }

    showNext();

    function onKey(e) {
      if (done || !state.active || !currentDir || e.repeat) return;
      const allCodes = dirs.flatMap(d => d.code);
      if (!allCodes.includes(e.code)) return;

      const answered = currentDir;
      const isCorrect = answered.code.includes(e.code);
      currentDir = null;

      arrowImg.style.filter = isCorrect
        ? 'drop-shadow(0 0 16px rgba(0,245,212,1)) brightness(1.4)'
        : 'drop-shadow(0 0 16px rgba(255,60,172,1)) brightness(0.4)';

      later(() => {
        if (!isCorrect) {
          done = true;
          endMiniGame(false);
          return;
        }
        current++;
        scoreEl.textContent = `${current}/${rounds}`;
        if (current >= rounds) {
          done = true;
          endMiniGame(true);
          return;
        }

        arrowWrap.style.transition = 'opacity 0.1s, transform 0.1s';
        arrowWrap.style.opacity = '0';
        arrowWrap.style.transform = `rotate(${answered.rotation}deg) scale(1.3)`;

        later(() => {
          arrowWrap.style.transition = 'none';
          arrowWrap.style.transform = `rotate(0deg) scale(0.6)`;
          arrowWrap.style.opacity = '0';
          nextFrame(() => {
            arrowWrap.style.transition = 'transform 0.15s cubic-bezier(0.34,1.56,0.64,1), opacity 0.1s';
            showNext();
          });
        }, 130);
      }, 100);
    }

    on(document, 'keydown', onKey);
  },
});

// Éponge
MINIGAMES.push({
  instruction: 'EFFACE LA TACHE !',
  color: '#33dd66',
  duration: 5,
  init() {
    let done = false;
    let health = 100;
    let pressed = false;
    const damagePerClick = Math.max(8, 20 / state.speed);
    const regenRate = 12 * state.speed;

    const blob = makeDiv('', {
      position: 'absolute', left: '50%', top: '44%', transform: 'translate(-50%,-50%)', cursor: 'pointer',
      pointerEvents: 'all', transition: 'transform 0.05s',
    });
    const blobImg = makeImg(
      'img/eponge.png',
      'width:160px;height:auto;image-rendering:pixelated;display:block;pointer-events:none;'
    );
    blob.appendChild(blobImg);
    gameArea.appendChild(blob);

    const track = makeDiv('', {
      position: 'absolute', left: '80px', right: '80px', bottom: '50px', height: '16px',
      background: 'rgba(255,255,255,0.06)', borderRadius: '100px',
    });
    const fill = makeDiv('', {
      height: '100%', width: '100%', borderRadius: '100px',
      background: 'linear-gradient(90deg,#33dd66,#ffe000)', transition: 'width 0.1s',
    });
    track.appendChild(fill);
    uiLayer.appendChild(track);

    const pctLabel = makeDiv('', {
      position: 'absolute', bottom: '72px', left: '50%', transform: 'translateX(-50%)', fontFamily: FONT,
      fontSize: '18px', color: 'rgba(255,255,255,0.5)', pointerEvents: 'none',
    });
    uiLayer.appendChild(pctLabel);

    blob.addEventListener('click', () => {
      if (done || !state.active) return;
      health = Math.max(0, health - damagePerClick);
      pressed = true;
      blob.style.transform = 'translate(-50%,-50%) scale(0.55)';
      later(() => {
        pressed = false;
      }, 60);
      if (health <= 0) {
        done = true;
        endMiniGame(true);
      }
    });

    let lastTs;
    function loop(ts) {
      if (!state.active || done) return;
      const dt = frameDt(ts, lastTs);
      lastTs = ts;
      health = Math.min(100, health + regenRate * dt);
      const pct = health / 100;
      fill.style.width = pct * 100 + '%';
      fill.style.background =
        pct > 0.5 ? 'linear-gradient(90deg,#33dd66,#ffe000)' : 'linear-gradient(90deg,#ff6b35,#ff3cac)';
      pctLabel.textContent = Math.round(health) + '%';
      blobImg.style.opacity = (0.4 + pct * 0.6).toString();
      const scale = 0.6 + pct * 0.6;
      if (!pressed) {
        blob.style.transform = `translate(-50%,-50%) scale(${scale})`;
      }
      nextFrame(loop);
    }
    nextFrame(loop);
  },
});

// Double Clic Exact
MINIGAMES.push({
  instruction: 'DOUBLE CLIC EXACTEMENT !',
  color: '#ff6b35',
  duration: 4,
  init() {
    let done = false;
    let clicks = 0;
    const WINDOW_MS = Math.max(300, 600 / state.speed);

    const target = makeDiv('', {
      position: 'absolute', left: '50%', top: '45%', transform: 'translate(-50%,-50%)', cursor: 'pointer',
      pointerEvents: 'all', background: 'none', border: 'none',
    });
    const targetImg = makeImg(
      'img/rond_2.png',
      'width:130px;height:130px;image-rendering:pixelated;display:block;pointer-events:none;filter:drop-shadow(0 0 16px rgba(255,107,53,0.7));transition:transform 0.08s,filter 0.08s;'
    );
    target.appendChild(targetImg);
    uiLayer.appendChild(target);

    const counter = makeDiv('', {
      position: 'absolute', top: '50px', left: '50%', transform: 'translateX(-50%)', fontFamily: FONT,
      fontSize: '36px', color: '#ff6b35', textShadow: '0 0 16px rgba(255,107,53,0.6)', pointerEvents: 'none',
    });
    counter.textContent = '0 clics';
    uiLayer.appendChild(counter);

    addHint('Exactement 2 fois — ni plus ni moins');

    target.addEventListener('click', () => {
      if (done || !state.active) return;
      clicks++;
      counter.textContent = `${clicks} clic${clicks > 1 ? 's' : ''}`;
      targetImg.style.transform = 'scale(0.88)';
      targetImg.style.filter = 'drop-shadow(0 0 24px rgba(255,107,53,1)) brightness(1.3)';
      later(() => {
        targetImg.style.transform = 'scale(1)';
        targetImg.style.filter = 'drop-shadow(0 0 16px rgba(255,107,53,0.7))';
      }, 80);

      // il faut exactement 2 clics : on attend un peu pour voir s'il y en a un 3e
      if (clicks === 1) {
        later(() => {
          if (done) return;
          if (clicks === 1) {
            done = true;
            endMiniGame(false);
          }
        }, WINDOW_MS * 2);
      } else if (clicks === 2) {
        later(() => {
          if (!done) {
            done = true;
            endMiniGame(true);
          }
        }, WINDOW_MS);
      } else if (clicks > 2) {
        done = true;
        endMiniGame(false);
      }
    });
  },
});

// Trajectoire
MINIGAMES.push({
  instruction: 'OÙ VA-T-ELLE ATTERRIR ?',
  color: '#ffe000',
  duration: 5,
  init() {
    let done = false;

    const startX = 30 + Math.random() * 100;
    const startY = GAME_H - 60;
    const vx = 80 + Math.random() * 80;
    const vy = -(200 + Math.random() * 120);
    const gravity = 300;

    const a = 0.5 * gravity,
      b2 = vy,
      c2 = startY - GAME_H;
    // moment où la chockbar touche le sol (équation du second degré)
    const disc = b2 * b2 - 4 * a * c2;
    const t = (-b2 + Math.sqrt(disc)) / (2 * a);
    const landX = Math.min(W - 20, Math.max(20, startX + vx * t));

    const svg = addSvgLayer();

    const ITEM_W = 72,
      ITEM_H = 72;
    const ballEl = makeSprite({
      href: 'img/chockbar.png', width: ITEM_W, height: ITEM_H, x: startX - ITEM_W / 2, y: startY - ITEM_H / 2,
    });
    ballEl.style.filter = 'drop-shadow(0 0 6px rgba(255,224,0,0.8))';
    svg.appendChild(ballEl);

    const HAPPY_W = 64,
      HAPPY_H = 64;
    const happyEl = makeSprite({
      href: 'img/happy.png', width: HAPPY_W, height: HAPPY_H, x: landX - HAPPY_W / 2, y: GAME_H - 20 - HAPPY_H,
      opacity: '0',
    });
    svg.appendChild(happyEl);

    const clickZone = makeDiv('', {
      position: 'absolute', left: '0', right: '0', bottom: '0', height: '60px', cursor: 'crosshair',
      pointerEvents: 'none', background: 'rgba(255,255,255,0.02)',
      borderTop: '1px solid rgba(255,255,255,0.06)',
    });
    gameArea.appendChild(clickZone);

    const hint = makeDiv('', {
      position: 'absolute', bottom: '16px', left: '50%', transform: 'translateX(-50%)', fontSize: '12px',
      color: 'rgba(255,255,255,0.35)', pointerEvents: 'none', whiteSpace: 'nowrap',
    });
    hint.textContent = 'Clique où la chockbar va toucher le sol';
    uiLayer.appendChild(hint);

    let elapsed = 0,
      lastTs;
    const hideAt = t * 0.55;
    let hidden = false;

    function loop(ts) {
      if (!state.active || done) return;
      const dt = frameDt(ts, lastTs);
      lastTs = ts;
      elapsed += dt;

      const bx = startX + vx * elapsed;
      const by = startY + vy * elapsed + 0.5 * gravity * elapsed * elapsed;

      const angle = Math.atan2(vy + gravity * elapsed, vx) * (180 / Math.PI);
      ballEl.setAttribute('transform', `rotate(${angle}, ${bx}, ${by})`);
      ballEl.setAttribute('x', bx - ITEM_W / 2);
      ballEl.setAttribute('y', by - ITEM_H / 2);

      if (!hidden && elapsed >= hideAt) {
        hidden = true;
        ballEl.setAttribute('opacity', '0');
        clickZone.style.pointerEvents = 'all';
      }

      nextFrame(loop);
    }
    nextFrame(loop);

    clickZone.addEventListener('click', e => {
      if (done || !state.active) return;
      done = true;

      const rect = clickZone.getBoundingClientRect();
      const clickX = (e.clientX - rect.left) / stageScale;
      const tolerance = Math.max(30, 60 / state.speed);
      const ok = Math.abs(clickX - landX) < tolerance;

      happyEl.setAttribute('opacity', '1');
      happyEl.style.filter = ok
        ? 'drop-shadow(0 0 12px rgba(0,245,212,1))'
        : 'drop-shadow(0 0 12px rgba(255,60,172,1))';

      const marker = makeSVGEl('line', {
        x1: landX, y1: GAME_H - 10, x2: landX, y2: GAME_H - 30, stroke: ok ? '#00f5d4' : '#ff3cac',
        'stroke-width': '3', 'stroke-linecap': 'round',
      });
      svg.appendChild(marker);

      later(() => endMiniGame(ok), 400);
    });
  },
});

// Pong Solo
MINIGAMES.push({
  instruction: 'NE RATE PAS !',
  touch: 'move',
  touchTip: 'Glisse le doigt pour bouger la raquette',
  color: '#00f5d4',
  duration: 8,
  init() {
    let done = false;
    const PAD_W = 100,
      PAD_H = 12,
      BALL_R = 9;
    let padX = W / 2;
    let bx = W / 2,
      by = GAME_H - 50;
    let vx = (80 + Math.random() * 50) * (Math.random() > 0.5 ? 1 : -1);
    let vy = 200 * state.speed;
    let bounces = 0;
    const needed = Math.max(2, Math.round(state.speed * 2));

    const svg = addSvgLayer();

    const wallEl = makeSVGEl('rect', { x: 0, y: 0, width: W, height: 10, fill: 'rgba(0,245,212,0.3)', rx: 0 });
    const padEl = makeSVGEl('rect', {
      width: PAD_W, height: PAD_H, rx: 6, fill: '#a259ff', filter: 'drop-shadow(0 0 8px rgba(162,89,255,0.7))',
    });
    svg.appendChild(wallEl);
    svg.appendChild(padEl);

    const BALL_SIZE = 24;
    const ballEl = makeSprite({ href: 'img/balle.png', width: BALL_SIZE, height: BALL_SIZE });
    ballEl.style.filter = 'drop-shadow(0 0 8px rgba(0,245,212,0.8))';
    svg.appendChild(ballEl);

    const scoreEl = makeDiv('', {
      position: 'absolute', top: '20px', left: '50%', transform: 'translateX(-50%)', fontFamily: FONT,
      fontSize: '22px', color: '#00f5d4', textShadow: '0 0 12px rgba(0,245,212,0.6)', pointerEvents: 'none',
    });
    scoreEl.textContent = `0/${needed}`;
    uiLayer.appendChild(scoreEl);

    function onMouseMove(e) {
      const rect = gameArea.getBoundingClientRect();
      padX = Math.max(PAD_W / 2, Math.min(W - PAD_W / 2, (e.clientX - rect.left) / stageScale));
    }
    on(gameArea, 'mousemove', onMouseMove);

    let lastTs;
    function loop(ts) {
      if (!state.active || done) return;
      const dt = frameDt(ts, lastTs);
      lastTs = ts;

      if (keys['ArrowLeft'] || keys['KeyA']) padX = Math.max(PAD_W / 2, padX - 280 * dt);
      if (keys['ArrowRight'] || keys['KeyD']) padX = Math.min(W - PAD_W / 2, padX + 280 * dt);

      bx += vx * dt;
      by += vy * dt;
      if (bx < BALL_R) {
        bx = BALL_R;
        vx = Math.abs(vx);
      }
      if (bx > W - BALL_R) {
        bx = W - BALL_R;
        vx = -Math.abs(vx);
      }
      if (by < BALL_R + 10) {
        by = BALL_R + 10;
        vy = Math.abs(vy);
        wallEl.setAttribute('fill', 'rgba(0,245,212,0.8)');
        later(() => wallEl.setAttribute('fill', 'rgba(0,245,212,0.3)'), 80);
      }

      const padY = GAME_H - 50;
      if (by > padY - BALL_R && by < padY + PAD_H && bx > padX - PAD_W / 2 && bx < padX + PAD_W / 2) {
        by = padY - BALL_R;
        vy = -Math.abs(vy);
        vx += (bx - padX) * 3;
        bounces++;
        scoreEl.textContent = `${bounces}/${needed}`;
        if (bounces >= needed) {
          done = true;
          endMiniGame(true);
          return;
        }
      }
      if (by > GAME_H + 20) {
        done = true;
        endMiniGame(false);
        return;
      }

      padEl.setAttribute('x', padX - PAD_W / 2);
      padEl.setAttribute('y', GAME_H - 50);
      ballEl.setAttribute('x', bx - BALL_SIZE / 2);
      ballEl.setAttribute('y', by - BALL_SIZE / 2);

      nextFrame(loop);
    }
    nextFrame(loop);
  },
});

// Saute
MINIGAMES.push({
  instruction: 'SAUTE !',
  touch: 'space',
  touchTip: "Touche l'écran pour sauter",
  color: '#33dd66',
  duration: 6,
  init() {
    let done = false;
    const GROUND = GAME_H - 80;
    const PLAYER_W = 60,
      PLAYER_H = 60;
    const OBS_W = 36,
      OBS_H = 40;
    let py = GROUND - PLAYER_H;
    let vy2 = 0;
    const gravity = 700;
    const jumpPower = -320;
    let grounded = true;

    const obstacles = [];
    let lastSpawn = 0;
    const spawnInterval = Math.max(900, 1500 / state.speed);

    const svg = addSvgLayer();

    const ground = makeSVGEl('rect', { x: 0, y: GROUND, width: W, height: 4, fill: 'rgba(51,221,102,0.3)', rx: 2 });
    svg.appendChild(ground);

    const playerImg = makeImg(
      'img/chockbar.png',
      `position:absolute;width:${PLAYER_W}px;height:${PLAYER_H}px;image-rendering:pixelated;pointer-events:none;left:${px(80)};top:${px(py)};`
    );
    gameArea.appendChild(playerImg);

    addHint('ESPACE ou CLIC pour sauter');

    function jump() {
      if (!grounded || done || !state.active) return;
      vy2 = jumpPower;
      grounded = false;
    }

    on(gameArea, 'click', jump);
    on(document, 'keydown', function kd(e) {
      if (e.code === 'Space') jump();
    });

    later(() => {
      if (!done && state.active) {
        done = true;
        endMiniGame(true);
      }
    }, 5500 / state.speed);

    let lastTs;
    function loop(ts) {
      if (!state.active || done) return;
      const dt = frameDt(ts, lastTs);
      lastTs = ts;

      vy2 += gravity * dt;
      py += vy2 * dt;
      if (py >= GROUND - PLAYER_H) {
        py = GROUND - PLAYER_H;
        vy2 = 0;
        grounded = true;
      }
      playerImg.style.top = px(py);

      if (ts - lastSpawn > spawnInterval) {
        lastSpawn = ts;
        const obsImg = makeImg(
          'img/pic.png',
          `position:absolute;width:${OBS_W}px;height:${OBS_H}px;image-rendering:pixelated;pointer-events:none;left:${px(W)};top:${px(GROUND - OBS_H)};`
        );
        gameArea.appendChild(obsImg);
        obstacles.push({ el: obsImg, x: W });
      }

      const obsSpeed = 220 * state.speed;
      for (let i = obstacles.length - 1; i >= 0; i--) {
        const o = obstacles[i];
        o.x -= obsSpeed * dt;
        o.el.style.left = px(o.x);

        if (o.x < -OBS_W) {
          o.el.remove();
          obstacles.splice(i, 1);
          continue;
        }

        if (o.x < 80 + PLAYER_W - 6 && o.x + OBS_W > 80 + 6 && py + PLAYER_H > GROUND - OBS_H + 6) {
          done = true;
          endMiniGame(false);
          return;
        }
      }

      nextFrame(loop);
    }
    nextFrame(loop);
  },
});

// Trouve l'Imposteur
MINIGAMES.push({
  instruction: "TROUVE L'IMPOSTEUR !",
  color: '#ff3cac',
  duration: 4,
  init() {
    let done = false;
    const groups = [
      { main: 'img/bullet_bleu.png', odd: 'img/bullet_cyan.png' },
      { main: 'img/heart.png', odd: 'img/heart_orange.png' },
      { main: 'img/pomme.png', odd: 'img/pomme_verte.png' },
    ];
    const group = groups[Math.floor(Math.random() * groups.length)];

    const gridSize = Math.min(3 + Math.round(state.speed * 0.5), 5);
    const total = gridSize * gridSize;
    const oddIdx = Math.floor(Math.random() * total);
    const CELL = Math.min(70, Math.floor((W - 40) / gridSize));
    const OX = (W - gridSize * CELL) / 2;
    const OY = (GAME_H - gridSize * CELL) / 2 - 10;

    for (let i = 0; i < total; i++) {
      const c = i % gridSize,
        r = Math.floor(i / gridSize);
      const isOdd = i === oddIdx;

      const btn = makeDiv('', {
        position: 'absolute', width: px(CELL - 6), height: px(CELL - 6), left: px(OX + c * CELL + 3),
        top: px(OY + r * CELL + 3), background: 'rgba(255,255,255,0.04)',
        border: '1px solid rgba(255,255,255,0.08)', borderRadius: '10px', display: 'flex', alignItems: 'center',
        justifyContent: 'center', cursor: 'pointer', pointerEvents: 'all',
        transition: 'transform 0.1s, background 0.1s',
      });

      const img = makeImg(
        isOdd ? group.odd : group.main,
        `width:${CELL * 0.6}px;height:${CELL * 0.6}px;image-rendering:pixelated;pointer-events:none;`
      );
      btn.appendChild(img);

      btn.addEventListener('mouseover', () => (btn.style.background = 'rgba(255,255,255,0.1)'));
      btn.addEventListener('mouseout', () => (btn.style.background = 'rgba(255,255,255,0.04)'));
      btn.addEventListener('click', () => {
        if (done || !state.active) return;
        done = true;
        endMiniGame(isOdd);
      });
      uiLayer.appendChild(btn);
    }
  },
});

// Mots Mêlés
MINIGAMES.push({
  instruction: 'TROUVE LE MOT !',
  color: '#a259ff',
  duration: 8,
  init() {
    let done = false;
    const words = ['CHAT', 'CHIEN', 'LUNE', 'ARBRE', 'POMME', 'NUAGE', 'PIANO', 'FLEUR'];
    const word = words[Math.floor(Math.random() * words.length)];
    const GRID_SIZE = 6;
    const CELL = 58;
    const OX = (W - GRID_SIZE * CELL) / 2,
      OY = (GAME_H - GRID_SIZE * CELL) / 2 - 10;
    const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

    const grid = Array.from({ length: GRID_SIZE }, () => Array(GRID_SIZE).fill(''));
    const dirs2 = [
      { dr: 0, dc: 1 },
      { dr: 1, dc: 0 },
      { dr: 1, dc: 1 },
    ];
    const dir = dirs2[Math.floor(Math.random() * dirs2.length)];
    let placed = false;
    for (let t = 0; t < 30 && !placed; t++) {
      const sr = Math.floor(Math.random() * (GRID_SIZE - (word.length - 1) * dir.dr));
      const sc = Math.floor(Math.random() * (GRID_SIZE - (word.length - 1) * dir.dc));
      let ok = true;
      for (let k = 0; k < word.length; k++) {
        if (grid[sr + k * dir.dr][sc + k * dir.dc] !== '') {
          ok = false;
          break;
        }
      }
      if (ok) {
        for (let k = 0; k < word.length; k++) grid[sr + k * dir.dr][sc + k * dir.dc] = word[k];
        placed = true;
      }
    }
    for (let r = 0; r < GRID_SIZE; r++)
      for (let c = 0; c < GRID_SIZE; c++)
        if (!grid[r][c]) grid[r][c] = letters[Math.floor(Math.random() * letters.length)];

    const sequence = word.split('');
    let clickIdx = 0;

    const wordLabel = makeDiv('', {
      position: 'absolute', bottom: '20px', left: '50%', transform: 'translateX(-50%)', fontFamily: FONT,
      fontSize: '18px', color: '#a259ff', textShadow: '0 0 12px rgba(162,89,255,0.6)', letterSpacing: '4px',
      pointerEvents: 'none',
    });
    wordLabel.textContent = `→ ${word}`;
    uiLayer.appendChild(wordLabel);

    for (let r = 0; r < GRID_SIZE; r++)
      for (let c = 0; c < GRID_SIZE; c++) {
        const letter = grid[r][c];
        const btn = makeDiv('', {
          position: 'absolute', width: px(CELL - 4), height: px(CELL - 4), left: px(OX + c * CELL + 2),
          top: px(OY + r * CELL + 2), background: 'rgba(255,255,255,0.04)',
          border: '1px solid rgba(255,255,255,0.1)', borderRadius: '8px', display: 'flex', alignItems: 'center',
          justifyContent: 'center', fontFamily: FONT, fontSize: '20px', color: 'rgba(255,255,255,0.8)',
          cursor: 'pointer', pointerEvents: 'all', transition: 'background 0.1s',
        });
        btn.textContent = letter;
        btn.dataset.r = r;
        btn.dataset.c = c;
        uiLayer.appendChild(btn);

        btn.addEventListener('click', () => {
          if (done || !state.active) return;
          if (letter === sequence[clickIdx]) {
            btn.style.background = 'rgba(162,89,255,0.4)';
            btn.style.border = '1px solid rgba(162,89,255,0.8)';
            btn.style.pointerEvents = 'none';
            clickIdx++;
            if (clickIdx >= word.length) {
              done = true;
              endMiniGame(true);
            }
          } else {
            done = true;
            endMiniGame(false);
          }
        });
      }
  },
});

// Rotation
MINIGAMES.push({
  instruction: 'TOURNE À LA BONNE POSITION !',
  touchTip: 'Touche la clé pour tourner de 45°, puis OK',
  color: '#ff6b35',
  duration: 5,
  init() {
    let done = false;
    const target = (1 + Math.floor(Math.random() * 7)) * 45;
    let current = 0;
    const tolerance = 20;

    const container = makeDiv('', {
      position: 'absolute', left: '50%', top: '44%', transform: 'translate(-50%,-50%)', width: '140px',
      height: '140px', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer',
      pointerEvents: 'all',
    });

    const arrow = makeDiv('', {
      fontSize: '80px', lineHeight: '1', transition: 'transform 0.12s', transform: 'rotate(0deg)',
    });
    arrow.innerHTML = '<img src="img/key.png" style="width:80px;height:auto;image-rendering:pixelated;">';
    container.appendChild(arrow);
    uiLayer.appendChild(container);

    const targetIcon = makeDiv('', {
      position: 'absolute', right: '50px', top: '50%', transform: 'translateY(-50%)', display: 'flex',
      flexDirection: 'column', alignItems: 'center', gap: '4px',
    });
    const targetArrow = makeDiv('', { fontSize: '48px', lineHeight: '1', transform: `rotate(${target}deg)` });
    targetArrow.innerHTML = '<img src="img/key.png" style="width:48px;height:auto;image-rendering:pixelated;">';
    const targetLabel = makeDiv('', { fontFamily: FONT, fontSize: '11px', color: 'rgba(255,255,255,0.35)' });
    targetLabel.textContent = 'Cible';
    targetIcon.appendChild(targetArrow);
    targetIcon.appendChild(targetLabel);
    uiLayer.appendChild(targetIcon);

    const angleLabel = makeDiv('', {
      position: 'absolute', bottom: '50px', left: '50%', transform: 'translateX(-50%)', fontFamily: FONT,
      fontSize: '22px', color: 'rgba(255,255,255,0.6)', pointerEvents: 'none',
    });
    angleLabel.textContent = `0°`;
    uiLayer.appendChild(angleLabel);

    addHint('Clique pour tourner de 45° | ESPACE = valider', 24);

    container.addEventListener('click', () => {
      if (done || !state.active) return;
      current = (current + 45) % 360;
      arrow.style.transform = `rotate(${current}deg)`;
      angleLabel.textContent = `${current}°`;
    });

    function validate() {
      if (done || !state.active) return;
      const diff = Math.min(Math.abs(current - target), 360 - Math.abs(current - target));
      done = true;
      endMiniGame(diff <= tolerance);
    }

    const validateBtn = makeDiv('timing-press-btn', {
      width: '110px', height: '56px', background: 'linear-gradient(135deg,#ff6b35,#ff3cac)', left: '50px',
      top: '44%', transform: 'translateY(-50%)', fontSize: '16px', borderRadius: '12px', fontFamily: FONT,
      color: 'white', pointerEvents: 'all', cursor: 'pointer', border: 'none', display: 'flex',
      alignItems: 'center', justifyContent: 'center', boxShadow: '0 4px 0 rgba(0,0,0,0.3)',
    });
    validateBtn.textContent = '✅ OK !';
    uiLayer.appendChild(validateBtn);
    validateBtn.addEventListener('click', validate);
    on(document, 'keydown', function kd(e) {
      if (e.code === 'Space') {
        validate();
      }
    });
  },
});

// Anti-Gravité
MINIGAMES.push({
  instruction: 'PASSE PAR LES PORTES !',
  touch: 'hold',
  touchTip: 'Maintiens pour propulser la fusée',
  color: '#a259ff',
  duration: 10,
  init() {
    let done = false;
    let ry = GAME_H / 2,
      rvy = 0;
    const GRAVITY = 250,
      THRUST = -220;
    const ROCKET_W = 38,
      ROCKET_H = 68;
    const gates = [];
    let lastGate = 0,
      gateInterval = Math.max(1400, 2000 / state.speed);
    let passed = 0;
    const needed = Math.max(2, Math.round(2 * state.speed));
    const gateW = Math.max(90, 140 / state.speed);

    const svg = addSvgLayer();

    const rocketEl = makeSprite({
      href: 'img/fusee.png', width: ROCKET_W, height: ROCKET_H, x: 80 - ROCKET_W / 2, y: ry - ROCKET_H / 2,
    });
    rocketEl.style.filter = 'drop-shadow(0 0 10px rgba(162,89,255,0.8))';
    svg.appendChild(rocketEl);

    const scoreEl = makeDiv('', {
      position: 'absolute', top: '20px', left: '50%', transform: 'translateX(-50%)', fontFamily: FONT,
      fontSize: '22px', color: '#a259ff', textShadow: '0 0 12px rgba(162,89,255,0.6)', pointerEvents: 'none',
    });
    scoreEl.textContent = `0/${needed}`;
    uiLayer.appendChild(scoreEl);

    addHint('Maintiens ESPACE ou clic pour propulser');

    function thrust() {
      if (!done && state.active) rvy = THRUST;
    }
    const thrustArea = makeDiv('', { position: 'absolute', inset: '0', cursor: 'pointer', pointerEvents: 'all' });
    gameArea.appendChild(thrustArea);
    let holding = false;
    thrustArea.addEventListener('mousedown', () => {
      holding = true;
      thrust();
    });
    on(document, 'mouseup', () => {
      holding = false;
    });

    let lastTs;
    function loop(ts) {
      if (!state.active || done) return;
      const dt = frameDt(ts, lastTs);
      lastTs = ts;

      if (holding || keys['Space'] || keys['ArrowUp'] || keys['KeyW']) rvy = THRUST;
      rvy += GRAVITY * dt;
      ry += rvy * dt;

      if (ry < ROCKET_H / 2) {
        ry = ROCKET_H / 2;
        rvy = 0;
      }
      if (ry > GAME_H - ROCKET_H / 2) {
        done = true;
        endMiniGame(false);
        return;
      }

      const tilt = Math.max(-30, Math.min(30, rvy * 0.08));
      rocketEl.setAttribute('x', 80 - ROCKET_W / 2);
      rocketEl.setAttribute('y', ry - ROCKET_H / 2);
      rocketEl.setAttribute('transform', `rotate(${tilt}, ${80}, ${ry})`);

      if (ts - lastGate > gateInterval) {
        lastGate = ts;
        const gy = 80 + Math.random() * (GAME_H - gateW - 100);
        const top = makeSVGEl('rect', { x: W, y: 0, width: 22, height: gy, fill: 'rgba(162,89,255,0.6)', rx: 4 });
        const bot = makeSVGEl('rect', {
          x: W, y: gy + gateW, width: 22, height: GAME_H, fill: 'rgba(162,89,255,0.6)', rx: 4,
        });
        svg.insertBefore(top, rocketEl);
        svg.insertBefore(bot, rocketEl);
        gates.push({ top, bot, x: W, gy, passed: false });
      }

      const gSpeed = 130 * state.speed;
      for (let i = gates.length - 1; i >= 0; i--) {
        const g = gates[i];
        g.x -= gSpeed * dt;
        g.top.setAttribute('x', g.x);
        g.bot.setAttribute('x', g.x);

        if (g.x < 80 + ROCKET_W / 2 && g.x + 22 > 80 - ROCKET_W / 2) {
          if (ry < g.gy || ry > g.gy + gateW) {
            done = true;
            endMiniGame(false);
            return;
          }
          if (!g.passed && g.x < 80) {
            g.passed = true;
            passed++;
            scoreEl.textContent = `${passed}/${needed}`;
            if (passed >= needed) {
              done = true;
              endMiniGame(true);
              return;
            }
          }
        }
        if (g.x < -30) {
          g.top.remove();
          g.bot.remove();
          gates.splice(i, 1);
        }
      }
      nextFrame(loop);
    }
    nextFrame(loop);
  },
});

// Addition Rapide
MINIGAMES.push({
  instruction: 'CALCULE VITE !',
  color: '#ffe000',
  duration: 4,
  init() {
    let done = false;
    const a = Math.floor(Math.random() * 10) + 1;
    const b = Math.floor(Math.random() * 10) + 1;
    const result = a + b;

    const question = makeDiv('', {
      position: 'absolute', left: '50%', top: '30%', transform: 'translate(-50%,-50%)', fontFamily: FONT,
      fontSize: '64px', color: 'white', textShadow: '0 0 20px rgba(255,224,0,0.5)', pointerEvents: 'none',
      whiteSpace: 'nowrap',
    });
    question.textContent = `${a} + ${b} = ?`;
    uiLayer.appendChild(question);

    const choices = [result];
    const used = new Set([result]);
    while (choices.length < 4) {
      const r = result + Math.floor(Math.random() * 8) - 4;
      if (r > 0 && !used.has(r)) {
        used.add(r);
        choices.push(r);
      }
    }
    for (let i = choices.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [choices[i], choices[j]] = [choices[j], choices[i]];
    }

    choices.forEach((v, i) => {
      const col = i % 2,
        row = Math.floor(i / 2);
      const btn = makeDiv('num-btn', {
        width: '110px', height: '80px', left: px(140 + col * 160), top: px(200 + row * 100), fontSize: '36px',
      });
      btn.textContent = v;
      btn.addEventListener('click', () => {
        if (done || !state.active) return;
        done = true;
        endMiniGame(v === result);
      });
      uiLayer.appendChild(btn);
    });
  },
});

// Magnétisme
MINIGAMES.push({
  instruction: 'GUIDE LES BILLES !',
  touch: 'move',
  touchTip: "Glisse le doigt pour bouger l'aimant",
  color: '#ff3cac',
  get duration() {
    return Math.max(6, 8 * state.speed);
  },
  init() {
    let done = false;
    const count = Math.min(2 + Math.round(state.speed), 5);
    const goalX = W - 80,
      goalY = GAME_H / 2,
      goalR = 40;
    const balls = [];

    const svg = addSvgLayer();

    const goalEl = makeSprite({
      href: 'img/receptacle_pink.png', width: goalR * 2, height: goalR * 2, x: goalX - goalR, y: goalY - goalR,
    });
    svg.appendChild(goalEl);

    const cursorEl = makeSprite({ href: 'img/aimant.png', width: '44', height: '44' });
    cursorEl.style.filter = 'drop-shadow(0 0 8px white)';
    svg.appendChild(cursorEl);

    for (let i = 0; i < count; i++) {
      const imgEl = makeSprite({ href: 'img/bullet_pink.png', width: '24', height: '24' });
      imgEl.style.filter = 'drop-shadow(0 0 6px rgba(255,60,172,0.6))';
      svg.insertBefore(imgEl, cursorEl);
      balls.push({
        x: 60 + Math.random() * 120,
        y: 80 + Math.random() * (GAME_H - 160),
        vx: 0,
        vy: 0,
        inGoal: false,
        locked: false,
        el: imgEl,
      });
    }

    const scoreEl = makeDiv('', {
      position: 'absolute', top: '20px', left: '50%', transform: 'translateX(-50%)', fontFamily: FONT,
      fontSize: '20px', color: '#ff3cac', pointerEvents: 'none',
    });
    scoreEl.textContent = `0/${count}`;
    uiLayer.appendChild(scoreEl);

    addHint('Déplace la souris pour guider les billes vers la cible');

    let mx = W / 2,
      my = GAME_H / 2;

    function onMouseMove(e) {
      const rect = gameArea.getBoundingClientRect();
      mx = (e.clientX - rect.left) / stageScale;
      my = (e.clientY - rect.top) / stageScale;
    }
    on(gameArea, 'mousemove', onMouseMove);

    let inGoalCount = 0,
      lastTs;
    function loop(ts) {
      if (!state.active || done) return;
      const dt = frameDt(ts, lastTs);
      lastTs = ts;

      cursorEl.setAttribute('x', mx - 22);
      cursorEl.setAttribute('y', my - 22);

      inGoalCount = 0;
      balls.forEach((b, bi) => {
        if (b.deposited) {
          inGoalCount++;
        } else if (b.attached) {
          b.x = mx + b.offsetX;
          b.y = my + b.offsetY;
          b.vx = 0;
          b.vy = 0;
          if (Math.hypot(b.x - goalX, b.y - goalY) < goalR - 10) {
            b.deposited = true;
            b.attached = false;
            b.x = goalX + ((bi % 3) - 1) * 14;
            b.y = goalY + Math.floor(bi / 3) * 14;
          }
        } else {
          const dx = mx - b.x,
            dy = my - b.y;
          const dist = Math.max(1, Math.hypot(dx, dy));
          const force = Math.min(20000, 600000 / (dist * dist));
          b.vx += (dx / dist) * force * dt;
          b.vy += (dy / dist) * force * dt;
          const damp = Math.pow(0.94, dt * 60);
          b.vx *= damp;
          b.vy *= damp;
          b.x += b.vx * dt;
          b.y += b.vy * dt;
          b.x = Math.max(12, Math.min(W - 12, b.x));
          b.y = Math.max(12, Math.min(GAME_H - 12, b.y));
          if (dist < 28) {
            b.attached = true;
            b.offsetX = b.x - mx;
            b.offsetY = b.y - my;
            b.vx = 0;
            b.vy = 0;
          }
        }
        b.el.setAttribute('x', b.x - 12);
        b.el.setAttribute('y', b.y - 12);
      });

      scoreEl.textContent = `${inGoalCount}/${count}`;
      goalEl.style.filter =
        inGoalCount === count ? 'drop-shadow(0 0 12px rgba(255,60,172,0.9)) brightness(1.3)' : 'none';

      if (inGoalCount >= count) {
        done = true;
        endMiniGame(true);
        return;
      }
      nextFrame(loop);
    }
    nextFrame(loop);
  },
});

// Puzzle Glissant
MINIGAMES.push({
  instruction: "RECONSTITUE L'IMAGE !",
  color: '#00f5d4',
  duration: 10,
  init() {
    let done = false;
    const TILE = 90,
      GAP = 12,
      COLS = 4;
    const OX = (W - COLS * (TILE + GAP)) / 2;
    const OY = GAME_H / 2 - TILE / 2 + 20;

    const pieces = [
      { file: 'img/eclair_timingbarre.png', label: '⚡' },
      { file: 'img/diamant.png', label: '💎' },
      { file: 'img/star.png', label: '⭐' },
      { file: 'img/sort_feu.png', label: '🔥' },
    ];

    const orderDisplay = makeDiv('', {
      position: 'absolute', top: '80px', left: '50%', transform: 'translateX(-50%)', display: 'flex',
      alignItems: 'center', gap: '10px', pointerEvents: 'none',
    });
    const orderLabel = makeDiv('', {
      fontFamily: FONT, fontSize: '14px', color: 'rgba(255,255,255,0.4)', whiteSpace: 'nowrap',
      alignSelf: 'center',
    });
    orderLabel.textContent = 'Ordre :';
    orderDisplay.appendChild(orderLabel);
    pieces.forEach(p => {
      const wrap = makeDiv('', {
        width: '48px', height: '48px', background: 'rgba(0,245,212,0.1)',
        border: '2px solid rgba(0,245,212,0.4)', borderRadius: '10px', display: 'flex', alignItems: 'center',
        justifyContent: 'center', overflow: 'hidden',
      });
      const img = makeImg(
        p.file,
        'width:34px;height:34px;image-rendering:pixelated;display:block;pointer-events:none;'
      );
      wrap.appendChild(img);
      orderDisplay.appendChild(wrap);
    });
    uiLayer.appendChild(orderDisplay);

    let order = [0, 1, 2, 3];
    do {
      for (let i = order.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [order[i], order[j]] = [order[j], order[i]];
      }
    } while (order.every((v, i) => v === i));

    function isSolved() {
      return order.every((v, i) => v === i);
    }

    function slotPos(i) {
      return { x: OX + i * (TILE + GAP), y: OY };
    }

    const tiles = [];
    let dragged = null;
    let dragOffX = 0,
      dragOffY = 0;

    for (let i = 0; i < 4; i++) {
      const pos = slotPos(i);
      const tile = makeDiv('', {
        position: 'absolute', width: px(TILE), height: px(TILE), borderRadius: '14px',
        background: 'rgba(0,245,212,0.08)', border: '2px solid rgba(0,245,212,0.3)', display: 'flex',
        alignItems: 'center', justifyContent: 'center', cursor: 'grab', pointerEvents: 'all', left: px(pos.x),
        top: px(pos.y), transition: 'left 0.15s, top 0.15s', boxShadow: '0 4px 12px rgba(0,0,0,0.3)',
        overflow: 'hidden',
      });

      const img = makeImg(
        pieces[order[i]].file,
        'width:64px;height:64px;image-rendering:pixelated;display:block;pointer-events:none;'
      );
      tile.appendChild(img);

      tile.dataset.slot = i;
      uiLayer.appendChild(tile);
      tiles.push(tile);
    }

    for (let i = 0; i < 4; i++) {
      const pos = slotPos(i);
      const num = makeDiv('', {
        position: 'absolute', left: px(pos.x), top: px(pos.y + TILE + 6), width: px(TILE), textAlign: 'center',
        fontFamily: FONT, fontSize: '13px', color: 'rgba(255,255,255,0.25)', pointerEvents: 'none',
      });
      num.textContent = `${i + 1}`;
      uiLayer.appendChild(num);
    }

    function snapAll() {
      tiles.forEach(tile => {
        const slot = parseInt(tile.dataset.slot);
        const pos = slotPos(slot);
        tile.style.transition = 'left 0.15s, top 0.15s';
        tile.style.left = px(pos.x);
        tile.style.top = px(pos.y);
      });
    }

    tiles.forEach(tile => {
      tile.addEventListener('mousedown', e => {
        if (done || !state.active) return;
        e.preventDefault();
        dragged = tile;
        const rect = uiLayer.getBoundingClientRect();
        dragOffX = (e.clientX - rect.left) / stageScale - parseInt(tile.style.left);
        dragOffY = (e.clientY - rect.top) / stageScale - parseInt(tile.style.top);
        tile.style.transition = 'none';
        tile.style.zIndex = '100';
        tile.style.transform = 'scale(1.1)';
        tile.style.boxShadow = '0 8px 24px rgba(0,245,212,0.4)';
      });
    });

    function onMouseMove(e) {
      if (!dragged || done) return;
      const rect = uiLayer.getBoundingClientRect();
      dragged.style.left = px((e.clientX - rect.left) / stageScale - dragOffX);
      dragged.style.top = px((e.clientY - rect.top) / stageScale - dragOffY);
    }

    function onMouseUp(e) {
      if (!dragged || done) return;
      dragged.style.zIndex = '';
      dragged.style.transform = '';
      dragged.style.boxShadow = '0 4px 12px rgba(0,0,0,0.3)';

      const rect = uiLayer.getBoundingClientRect();
      const cx = (e.clientX - rect.left) / stageScale;
      const cy = (e.clientY - rect.top) / stageScale;

      let closestSlot = -1,
        closestDist = Infinity;
      for (let i = 0; i < 4; i++) {
        const pos = slotPos(i);
        const dist = Math.hypot(cx - (pos.x + TILE / 2), cy - (pos.y + TILE / 2));
        if (dist < closestDist) {
          closestDist = dist;
          closestSlot = i;
        }
      }

      const fromSlot = parseInt(dragged.dataset.slot);

      if (closestSlot !== fromSlot && closestDist < TILE) {
        const targetTile = tiles.find(t => parseInt(t.dataset.slot) === closestSlot);
        dragged.dataset.slot = closestSlot;
        targetTile.dataset.slot = fromSlot;
        [order[fromSlot], order[closestSlot]] = [order[closestSlot], order[fromSlot]];

        dragged.style.background = 'rgba(0,245,212,0.25)';
        targetTile.style.background = 'rgba(0,245,212,0.25)';
        later(() => {
          if (dragged) dragged.style.background = 'rgba(0,245,212,0.08)';
          targetTile.style.background = 'rgba(0,245,212,0.08)';
        }, 200);
      }

      snapAll();
      dragged = null;

      if (isSolved()) {
        done = true;
        endMiniGame(true);
      }
    }

    on(document, 'mousemove', onMouseMove);
    on(document, 'mouseup', onMouseUp);

    addHint('Glisse les pièces dans le bon ordre');
  },
});

// Survie Maximum
MINIGAMES.push({
  instruction: 'SURVIE !',
  touch: 'move',
  touchTip: 'Glisse le doigt pour esquiver',
  color: '#ff3cac',
  duration: 10,
  init() {
    let done = false;
    let mx = W / 2,
      my = GAME_H / 2;
    const PLAYER_W = 36,
      PLAYER_H = 36;
    const PLAYER_R = 16;
    const enemyCount = Math.min(4 + Math.round(state.speed * 2), 12);
    const enemies = [];

    const svg = addSvgLayer();

    const playerEl = makeSprite({ href: 'img/chockbar.png', width: PLAYER_W, height: PLAYER_H });
    playerEl.style.filter = 'drop-shadow(0 0 8px rgba(255,224,0,0.8))';
    svg.appendChild(playerEl);

    for (let i = 0; i < enemyCount; i++) {
      const angle = Math.random() * Math.PI * 2;
      const dist = 150 + Math.random() * 150;
      const SIZE = 64 + Math.random() * 10;

      const imgEl = makeSprite({ href: 'img/hihihi.png', width: SIZE, height: SIZE });
      imgEl.style.filter = 'drop-shadow(0 0 6px rgba(255,60,172,0.7))';
      svg.insertBefore(imgEl, playerEl);

      enemies.push({
        x: W / 2 + Math.cos(angle) * dist,
        y: GAME_H / 2 + Math.sin(angle) * dist,
        vx: (Math.random() - 0.5) * 60,
        vy: (Math.random() - 0.5) * 60,
        r: SIZE / 2,
        size: SIZE,
        speed: 60 + Math.random() * 80 * state.speed,
        el: imgEl,
      });
    }

    addHint('Souris ou WASD pour esquiver');

    function onMouseMove(e) {
      const rect = gameArea.getBoundingClientRect();
      mx = (e.clientX - rect.left) / stageScale;
      my = (e.clientY - rect.top) / stageScale;
    }
    on(gameArea, 'mousemove', onMouseMove);
    later(() => {
      if (!done && state.active) {
        done = true;
        endMiniGame(true);
      }
    }, 9000 / state.speed);

    let lastTs;
    function loop(ts) {
      if (!state.active || done) return;
      const dt = frameDt(ts, lastTs);
      lastTs = ts;

      const spd = 200;
      if (keys['ArrowLeft'] || keys['KeyA']) mx = Math.max(PLAYER_W / 2, mx - spd * dt);
      if (keys['ArrowRight'] || keys['KeyD']) mx = Math.min(W - PLAYER_W / 2, mx + spd * dt);
      if (keys['ArrowUp'] || keys['KeyW']) my = Math.max(PLAYER_H / 2, my - spd * dt);
      if (keys['ArrowDown'] || keys['KeyS']) my = Math.min(GAME_H - PLAYER_H / 2, my + spd * dt);

      playerEl.setAttribute('x', mx - PLAYER_W / 2);
      playerEl.setAttribute('y', my - PLAYER_H / 2);

      enemies.forEach(e => {
        const dx = mx - e.x,
          dy = my - e.y,
          dist = Math.max(1, Math.hypot(dx, dy));
        e.vx += (dx / dist) * e.speed * dt;
        e.vy += (dy / dist) * e.speed * dt;
        const damp = Math.pow(0.95, dt * 60);
        e.vx *= damp;
        e.vy *= damp;
        e.x += e.vx * dt;
        e.y += e.vy * dt;
        e.x = Math.max(e.r, Math.min(W - e.r, e.x));
        e.y = Math.max(e.r, Math.min(GAME_H - e.r, e.y));

        e.el.setAttribute('x', e.x - e.size / 2);
        e.el.setAttribute('y', e.y - e.size / 2);

        if (Math.hypot(mx - e.x, my - e.y) < PLAYER_R + e.r - 4) {
          done = true;
          endMiniGame(false);
          return;
        }
      });

      nextFrame(loop);
    }
    nextFrame(loop);
  },
});
// Pair ou Impair
MINIGAMES.push({
  instruction: 'PAIR OU IMPAIR ?',
  color: '#a259ff',
  duration: 3,
  init() {
    let done = false;
    const numbers = [];
    const count = Math.max(2, Math.round(state.speed * 1.5));

    function nextRound() {
      if (done || !state.active) return;
      const n = Math.floor(Math.random() * 50) + 1;
      numbers.push(n);
      numberEl.textContent = n;
      numberEl.style.transform = 'translate(-50%,-50%) scale(1.3)';
      later(() => (numberEl.style.transform = 'translate(-50%,-50%)'), 100);
    }

    const numberEl = makeDiv('', {
      position: 'absolute', left: '50%', top: '38%', transform: 'translate(-50%,-50%)', fontFamily: FONT,
      fontSize: '90px', color: 'white', textShadow: '0 0 24px rgba(162,89,255,0.7)', pointerEvents: 'none',
      transition: 'transform 0.1s',
    });
    uiLayer.appendChild(numberEl);

    const progressEl = makeDiv('', {
      position: 'absolute', top: '20px', left: '50%', transform: 'translateX(-50%)', fontFamily: FONT,
      fontSize: '16px', color: 'rgba(162,89,255,0.6)', pointerEvents: 'none',
    });
    uiLayer.appendChild(progressEl);

    let current = 0;

    const btnPair = makeDiv('click-btn', {
      width: '130px', height: '70px', background: 'linear-gradient(135deg,#a259ff,#ff3cac)', left: '60px',
      top: '65%', fontSize: '20px',
    });
    btnPair.textContent = 'PAIR';
    btnPair.style.pointerEvents = 'all';

    const btnImpair = makeDiv('click-btn', {
      width: '130px', height: '70px', background: 'linear-gradient(135deg,#00f5d4,#0066ff)', right: '60px',
      left: 'auto', top: '65%', fontSize: '20px',
    });
    btnImpair.textContent = 'IMPAIR';
    btnImpair.style.pointerEvents = 'all';

    uiLayer.appendChild(btnPair);
    uiLayer.appendChild(btnImpair);

    function answer(isPair) {
      if (done || !state.active) return;
      const n = numbers[current];
      const correct = (n % 2 === 0) === isPair;
      if (!correct) {
        done = true;
        endMiniGame(false);
        return;
      }
      current++;
      progressEl.textContent = `${current}/${count}`;
      if (current >= count) {
        done = true;
        endMiniGame(true);
        return;
      }
      nextRound();
    }

    btnPair.addEventListener('click', () => answer(true));
    btnImpair.addEventListener('click', () => answer(false));

    nextRound();
    progressEl.textContent = `0/${count}`;
  },
});

// Saut en Longueur
MINIGAMES.push({
  instruction: 'SAUTE SUR LE BATEAU !',
  touch: 'hold',
  touchTip: 'Maintiens pour charger, relâche pour sauter',
  color: '#33dd66',
  duration: 6,
  init() {
    let done = false;
    let charging = false;
    let power = 0;
    let released = false;
    let jumpDist = 0;

    const targetMin = 0.5;
    const targetMax = 0.78;
    const visMax = 0.95;

    const svg = addSvgLayer();

    const floorY = GAME_H - 150;
    const boatVisualY = floorY - 80;

    const platform = makeSVGEl('rect', { x: 20, y: floorY, width: 60, height: 10, fill: '#555', rx: 5 });
    svg.appendChild(platform);

    const boatW = visMax * W - targetMin * W;
    const boatEl = makeSVGEl('image', {
      href: 'img/bateau.png', x: targetMin * W, y: boatVisualY, width: boatW, height: 120,
      style: 'image-rendering:pixelated; transition: filter 0.3s;',
    });
    svg.appendChild(boatEl);

    const pSize = 50;
    const playerEl = makeSVGEl('image', {
      href: 'img/capitaine.png', x: 50 - pSize / 2, y: floorY - pSize, width: pSize, height: pSize,
      style: 'image-rendering:pixelated',
    });
    svg.appendChild(playerEl);

    const barTrack = makeDiv('', {
      position: 'absolute', left: '60px', right: '60px', bottom: '60px', height: '20px',
      background: 'rgba(255,255,255,0.06)', borderRadius: '100px',
    });
    const barFill = makeDiv('', {
      height: '100%', width: '0%', borderRadius: '100px', background: 'linear-gradient(90deg,#33dd66,#ffe000)',
    });
    barTrack.appendChild(barFill);
    uiLayer.appendChild(barTrack);

    function startCharge() {
      if (!released && !done && state.active) charging = true;
    }
    function release() {
      if (!charging || released || done) return;
      charging = false;
      released = true;
      jumpDist = power;
      animateJump();
    }

    const clickArea = makeDiv('', { position: 'absolute', inset: '0', cursor: 'pointer', pointerEvents: 'all' });
    gameArea.appendChild(clickArea);
    clickArea.addEventListener('mousedown', startCharge);
    on(document, 'mouseup', release);
    const kd = e => {
      if (e.code === 'Space') {
        e.preventDefault();
        startCharge();
      }
    };
    const ku = e => {
      if (e.code === 'Space') release();
    };
    on(document, 'keydown', kd);
    on(document, 'keyup', ku);

    function animateJump() {
      let t = 0,
        lastJumpTs;
      const duration = 0.8;
      const startX = 50 - pSize / 2;
      const startY = floorY - pSize;
      const totalJumpX = jumpDist * W;

      function jumpLoop(ts) {
        if (!state.active) return;
        t += frameDt(ts, lastJumpTs);
        lastJumpTs = ts;
        const progress = Math.min(1, t / duration);
        const curX = startX + totalJumpX * progress;
        const arcH = Math.sin(progress * Math.PI) * 100;
        const curY = startY - arcH;

        playerEl.setAttribute('x', curX);
        playerEl.setAttribute('y', curY);

        if (progress < 1) {
          nextFrame(jumpLoop);
        } else {
          const ok = jumpDist >= targetMin && jumpDist <= targetMax;

          if (ok) {
            boatEl.style.filter = 'drop-shadow(0 0 15px #00f5d4)';
            playerEl.setAttribute('y', floorY - pSize + 10);
          } else {
            playerEl.style.transition = 'transform 0.6s ease-in, opacity 0.3s';
            playerEl.style.transform = 'translateY(200px) rotate(90deg)';
            playerEl.style.opacity = '0';
          }

          later(() => {
            done = true;
            endMiniGame(ok);
          }, 500);
        }
      }
      nextFrame(jumpLoop);
    }

    let lastTs;
    function loop(ts) {
      if (!state.active || done || released) return;
      const dt = frameDt(ts, lastTs);
      lastTs = ts;
      if (charging) power = Math.min(1, power + dt * 0.8);
      barFill.style.width = power * 100 + '%';
      barFill.style.background = power > targetMax ? '#ff3cac' : '#33dd66';
      if (power >= 1) release();
      nextFrame(loop);
    }
    nextFrame(loop);
  },
});

// Attrape le Voleur
MINIGAMES.push({
  instruction: 'ATTRAPE LE VOLEUR !',
  color: '#ff3cac',
  duration: 5,
  init() {
    let done = false;
    const needed = Math.max(2, Math.round(state.speed * 1.5));
    let caught = 0;

    const scoreEl = makeDiv('', {
      position: 'absolute', top: '16px', left: '50%', transform: 'translateX(-50%)', fontFamily: FONT,
      fontSize: '24px', color: '#ff3cac', textShadow: '0 0 12px rgba(255,60,172,0.6)', pointerEvents: 'none',
    });
    scoreEl.textContent = `0/${needed}`;
    uiLayer.appendChild(scoreEl);

    let thief = null;

    function spawnThief() {
      if (done || !state.active) return;
      if (thief && thief.parentNode) thief.remove();

      const x = 40 + Math.random() * (W - 80);
      const y = 60 + Math.random() * (GAME_H - 100);

      thief = makeDiv('', {
        position: 'absolute', width: '75px', height: '75px', left: px(x - 37), top: px(y - 37),
        cursor: 'pointer', pointerEvents: 'all', transition: 'opacity 0.15s',
        animation: 'thiefWobble 0.4s ease-in-out infinite alternate',
      });

      const img = makeImg(
        'img/voleur.png',
        'width:100%;height:100%;display:block;pointer-events:none;image-rendering:pixelated;'
      );
      thief.appendChild(img);

      uiLayer.appendChild(thief);

      const disappear = later(
        () => {
          if (thief && thief.parentNode) {
            thief.style.opacity = '0';
            later(() => thief && thief.remove(), 150);
          }
          if (!done && state.active) later(spawnThief, Math.random() * 400 + 200);
        },
        Math.max(400, 900 / state.speed)
      );

      thief.addEventListener('click', () => {
        if (done || !state.active) return;
        clearTimeout(disappear);
        thief.style.transform = 'scale(1.5)';
        thief.style.opacity = '0';
        later(() => thief && thief.remove(), 200);
        caught++;
        scoreEl.textContent = `${caught}/${needed}`;
        if (caught >= needed) {
          done = true;
          endMiniGame(true);
          return;
        }
        later(spawnThief, 200);
      });
    }

    spawnThief();
  },
});

// Le Plus Rapide
MINIGAMES.push({
  instruction: 'CLIQUE LE PLUS RAPIDE !',
  color: '#ffe000',
  duration: 4,
  init() {
    let done = false;
    const animals = ['img/escargot.png', 'img/cheval.png', 'img/tortue.png', 'img/renard.png', 'img/lapin.png'];
    const a = Math.floor(Math.random() * animals.length);
    let b;
    do {
      b = Math.floor(Math.random() * animals.length);
    } while (b === a);

    const speedA = 30 + Math.random() * 120;
    let speedB;
    // les deux vitesses doivent être assez différentes pour se voir
    do {
      speedB = 30 + Math.random() * 120;
    } while (Math.abs(speedA - speedB) < 30);
    const faster = speedA > speedB ? 'A' : 'B';
    let xA = 50,
      xB = 50,
      yA = GAME_H / 3,
      yB = (2 * GAME_H) / 3;

    function makeAnimalEl(src, x, y) {
      const el = makeDiv('', {
        position: 'absolute', width: '64px', height: '64px', left: px(x), top: px(y - 32), pointerEvents: 'all',
        cursor: 'pointer',
      });
      const img = makeImg(src, 'width:64px;height:64px;image-rendering:pixelated;display:block;pointer-events:none;');
      el.appendChild(img);
      return el;
    }

    const elA = makeAnimalEl(animals[a], xA, yA);
    const elB = makeAnimalEl(animals[b], xB, yB);
    gameArea.appendChild(elA);
    gameArea.appendChild(elB);

    for (let i = 0; i < 2; i++) {
      const track = makeDiv('', {
        position: 'absolute', left: '0', right: '0', height: '4px', top: px((i === 0 ? yA : yB) + 32),
        background: 'rgba(255,255,255,0.05)', borderRadius: '100px',
      });
      gameArea.appendChild(track);
    }

    elA.addEventListener('click', () => {
      if (!done && state.active) {
        done = true;
        endMiniGame(faster === 'A');
      }
    });
    elB.addEventListener('click', () => {
      if (!done && state.active) {
        done = true;
        endMiniGame(faster === 'B');
      }
    });

    let lastTs;
    function loop(ts) {
      if (!state.active || done) return;
      const dt = frameDt(ts, lastTs);
      lastTs = ts;
      xA += speedA * dt;
      xB += speedB * dt;
      xA = xA % (W + 64);
      xB = xB % (W + 64);
      elA.style.left = px(xA);
      elB.style.left = px(xB);
      nextFrame(loop);
    }
    nextFrame(loop);

    addHint("Clique l'animal le plus rapide");
  },
});

// Jonglage
MINIGAMES.push({
  instruction: 'JONGLE !',
  color: '#ff6b35',
  duration: 7,
  init() {
    let done = false;
    const ballCount = 2;
    const balls = [];

    let started = false;
    let clickedStart = 0;
    let survivalTime = 0;
    const REQUIRED_TIME = 5;

    const scoreEl = makeDiv('', {
      position: 'absolute', top: '16px', left: '50%', transform: 'translateX(-50%)', fontFamily: FONT,
      fontSize: '22px', color: '#ff6b35', textShadow: '0 0 12px rgba(255,107,53,0.6)', pointerEvents: 'none',
    });
    scoreEl.textContent = `Prépare-toi...`;
    uiLayer.appendChild(scoreEl);

    const GRAVITY2 = 120 * state.speed;

    function spawnBall(i) {
      const x = 80 + (i / (ballCount - 1 || 1)) * (W - 160) + (Math.random() - 0.5) * 40;

      const el = makeImg(
        i % 2 === 0 ? 'img/bullet_pink.png' : 'img/bullet_cyan.png',
        `position:absolute;width:44px;height:44px;image-rendering:pixelated;cursor:pointer;pointer-events:all;left:${px(x - 22)};top:${px(150)};filter:drop-shadow(0 0 8px rgba(255,60,172,0.6));transition:transform 0.06s;z-index:10;`
      );
      gameArea.appendChild(el);

      const ball = { el, x, y: 150, vy: 0, alive: true, idx: i, clickedOnce: false };

      balls.push(ball);

      el.addEventListener('click', () => {
        if (done || !ball.alive || !state.active) return;

        if (!started) {
          if (!ball.clickedOnce) {
            ball.clickedOnce = true;
            clickedStart++;

            el.style.transform = 'scale(1.3)';
            later(() => {
              if (el.parentNode) el.style.transform = 'scale(1)';
            }, 120);

            if (clickedStart >= ballCount) {
              started = true;
              balls.forEach(b => {
                b.vy = -(200 + Math.random() * 80);
              });
              survivalTime = 0;
              scoreEl.textContent = `0.0 / ${REQUIRED_TIME}s`;
            }
          }
          return;
        }

        ball.vy = -(200 + Math.random() * 80);
        el.style.transform = 'scale(1.25)';
        later(() => {
          if (el.parentNode) el.style.transform = 'scale(1)';
        }, 80);
      });

      return ball;
    }

    for (let i = 0; i < ballCount; i++) spawnBall(i);

    let lastTs;

    function loop(ts) {
      if (!state.active || done) return;

      const dt = frameDt(ts, lastTs);
      lastTs = ts;

      if (started) {
        survivalTime += dt;
        scoreEl.textContent = `${survivalTime.toFixed(1)} / ${REQUIRED_TIME}s`;

        if (survivalTime >= REQUIRED_TIME) {
          done = true;
          endMiniGame(true);
          return;
        }
      }

      for (const b of balls) {
        if (!b.alive) continue;

        if (started) {
          b.vy += GRAVITY2 * dt;
          b.y += b.vy * dt;
        }

        b.el.style.top = px(b.y);

        if (started && b.y > GAME_H) {
          done = true;
          endMiniGame(false);
          return;
        }
      }

      nextFrame(loop);
    }

    nextFrame(loop);

    addHint('Clique chaque balle pour démarrer, puis empêche-les de tomber pendant 5 secondes');
  },
});

// Typage Rapide
MINIGAMES.push({
  instruction: 'TAPE VITE !',
  touch: 'keys',
  touchTip: "Tape les lettres dans l'ordre",
  color: '#a259ff',
  duration: 5,
  init() {
    let done = false;
    const LENGTH = Math.max(4, Math.round(4 + state.speed * 1.5));
    const CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
    const sequence = Array.from({ length: LENGTH }, () => CHARS[Math.floor(Math.random() * CHARS.length)]).join('');
    let idx = 0;

    const seqEl = makeDiv('', {
      position: 'absolute', left: '50%', top: '38%', transform: 'translate(-50%,-50%)', fontFamily: FONT,
      fontSize: '52px', letterSpacing: '10px', lineHeight: '1', pointerEvents: 'none', whiteSpace: 'nowrap',
    });
    uiLayer.appendChild(seqEl);

    function render() {
      seqEl.innerHTML = sequence
        .split('')
        .map((c, i) => {
          const color = i < idx ? '#00f5d4' : i === idx ? 'white' : 'rgba(255,255,255,0.2)';
          const scale = i === idx ? 'display:inline-block;transform:scale(1.3);' : '';
          return `<span style="color:${color};${scale}">${c}</span>`;
        })
        .join('');
    }
    render();

    addHint("Tape les lettres dans l'ordre");

    function onKey(e) {
      if (done || !state.active) return;
      const key = e.key.toUpperCase();
      if (key.length !== 1 || !/[A-Z]/.test(key)) return;
      if (key === sequence[idx]) {
        idx++;
        render();
        if (idx >= LENGTH) {
          done = true;
          endMiniGame(true);
        }
      } else {
        seqEl.style.animation = 'typeShake 0.2s';
        done = true;
        later(() => endMiniGame(false), 200);
      }
    }

    on(document, 'keydown', onKey);
  },
});

// Photo Floue
MINIGAMES.push({
  instruction: "QU'EST-CE QUE C'EST ?",
  color: '#a259ff',
  duration: 5,
  init() {
    let done = false;

    const items3 = [
      {
        file: 'img/ballon_helium.png',
        choices: ['img/ballon_helium.png', 'img/ballon_vert.png', 'img/cible_mouvante.png', 'img/diamant.png'],
      },
      {
        file: 'img/ampoule_allumee.png',
        choices: ['img/ampoule_allumee.png', 'img/eclair_timingbarre.png', 'img/diamant.png', 'img/ballon_vert.png'],
      },
      {
        file: 'img/arcavecfleche.png',
        choices: ['img/arcavecfleche.png', 'img/cible_mouvante.png', 'img/eclair_timingbarre.png', 'img/pingouin.png'],
      },
      {
        file: 'img/cible_mouvante.png',
        choices: ['img/cible_mouvante.png', 'img/arcavecfleche.png', 'img/ballon_helium.png', 'img/pomme_verte.png'],
      },
      {
        file: 'img/diamant.png',
        choices: ['img/diamant.png', 'img/ampoule_allumee.png', 'img/carotte.png', 'img/cible_mouvante.png'],
      },
      {
        file: 'img/carotte.png',
        choices: ['img/carotte.png', 'img/pomme_verte.png', 'img/tortue.png', 'img/cheval.png'],
      },
      { file: 'img/cheval.png', choices: ['img/cheval.png', 'img/tortue.png', 'img/pingouin.png', 'img/souris.png'] },
      {
        file: 'img/pomme_verte.png',
        choices: ['img/pomme_verte.png', 'img/carotte.png', 'img/ballon_vert.png', 'img/ampoule_allumee.png'],
      },
      { file: 'img/tortue.png', choices: ['img/tortue.png', 'img/cheval.png', 'img/souris.png', 'img/pingouin.png'] },
      { file: 'img/voleur.png', choices: ['img/voleur.png', 'img/pingouin.png', 'img/souris.png', 'img/cheval.png'] },
      { file: 'img/souris.png', choices: ['img/souris.png', 'img/tortue.png', 'img/voleur.png', 'img/pingouin.png'] },
      { file: 'img/pingouin.png', choices: ['img/pingouin.png', 'img/souris.png', 'img/cheval.png', 'img/voleur.png'] },
      {
        file: 'img/eclair_timingbarre.png',
        choices: ['img/eclair_timingbarre.png', 'img/ampoule_allumee.png', 'img/diamant.png', 'img/arcavecfleche.png'],
      },
      {
        file: 'img/ballon_vert.png',
        choices: ['img/ballon_vert.png', 'img/ballon_helium.png', 'img/carotte.png', 'img/pomme_verte.png'],
      },
    ];

    const item = items3[Math.floor(Math.random() * items3.length)];
    const choices3 = [...item.choices].sort(() => Math.random() - 0.5);

    const BLUR_START = 20;
    const BLUR_END = 18;
    let blur = BLUR_START;

    const blurTarget = makeImg(
      item.file,
      `position:absolute;left:50%;top:32%;transform:translate(-50%,-50%);width:140px;height:auto;image-rendering:pixelated;pointer-events:none;filter:blur(${blur}px);transition:filter 0.1s;`
    );
    gameArea.appendChild(blurTarget);

    let startTime = performance.now();
    const duration2 = 3500 / state.speed;
    function loop(ts) {
      if (!state.active || done) return;
      const t = Math.min(1, (ts - startTime) / duration2);
      blur = BLUR_START - (BLUR_START - BLUR_END) * t;
      blurTarget.style.filter = `blur(${blur}px)`;
      nextFrame(loop);
    }
    nextFrame(loop);

    choices3.forEach((c, i) => {
      const col = i % 2,
        row = Math.floor(i / 2);
      const btn = makeDiv('', {
        position: 'absolute', width: '110px', height: '90px', left: px(130 + col * 160),
        top: px(220 + row * 105), background: 'rgba(255,255,255,0.06)',
        border: '2px solid rgba(255,255,255,0.1)', borderRadius: '12px', display: 'flex', alignItems: 'center',
        justifyContent: 'center', cursor: 'pointer', pointerEvents: 'all',
        transition: 'background 0.1s, transform 0.1s',
      });

      const img = makeImg(c, 'width:64px;height:auto;image-rendering:pixelated;pointer-events:none;');
      btn.appendChild(img);

      btn.addEventListener('mouseenter', () => (btn.style.transform = 'scale(1.08)'));
      btn.addEventListener('mouseleave', () => (btn.style.transform = 'scale(1)'));
      btn.addEventListener('click', () => {
        if (done || !state.active) return;

        blurTarget.style.filter = 'blur(0px)';
        done = true;
        endMiniGame(c === item.file);
      });
      uiLayer.appendChild(btn);
    });

    addHint("L'image se précise... clique vite !");
  },
});

// Contrôles Inversés
MINIGAMES.push({
  instruction: 'CONTRÔLES INVERSÉS !',
  touch: 'dpad',
  touchTip: 'Attention : les flèches sont inversées',
  color: '#a259ff',
  duration: 5,
  init() {
    let done = false;
    let px2 = W / 2,
      py2 = GAME_H / 2;
    const centerX = W / 2;
    const centerY = GAME_H / 2;
    const MIN_DIST = Math.min(W, GAME_H) * 0.35;
    let goalX, goalY, dist;
    do {
      goalX = 60 + Math.random() * (W - 120);
      goalY = 60 + Math.random() * (GAME_H - 120);
      dist = Math.hypot(goalX - centerX, goalY - centerY);
    } while (dist < MIN_DIST);

    const svg = addSvgLayer();

    const goalImg = makeSprite({ href: 'img/fromage.png', width: '44', height: '44', x: goalX - 22, y: goalY - 22 });
    goalImg.style.filter = 'drop-shadow(0 0 8px rgba(255,224,0,0.8))';
    svg.appendChild(goalImg);

    const playerImg = makeSprite({ href: 'img/souris.png', width: '40', height: '40', x: px2 - 20, y: py2 - 20 });
    playerImg.style.filter = 'drop-shadow(0 0 8px rgba(162,89,255,0.7))';
    svg.appendChild(playerImg);

    addHint('⬅ va à droite · ➡ va à gauche · ⬆ va en bas · ⬇ va en haut');

    let lastTs;
    function loop(ts) {
      if (!state.active || done) return;
      const dt = frameDt(ts, lastTs);
      lastTs = ts;
      const spd = 180;
      if (keys['ArrowLeft'] || keys['KeyA']) px2 = Math.min(W - 20, px2 + spd * dt);
      if (keys['ArrowRight'] || keys['KeyD']) px2 = Math.max(20, px2 - spd * dt);
      if (keys['ArrowUp'] || keys['KeyW']) py2 = Math.min(GAME_H - 20, py2 + spd * dt);
      if (keys['ArrowDown'] || keys['KeyS']) py2 = Math.max(20, py2 - spd * dt);

      playerImg.setAttribute('x', px2 - 20);
      playerImg.setAttribute('y', py2 - 20);

      if (Math.hypot(px2 - goalX, py2 - goalY) < 30) {
        done = true;
        endMiniGame(true);
      }
      nextFrame(loop);
    }
    nextFrame(loop);
  },
});

// Sorcier
MINIGAMES.push({
  instruction: 'CAST THE SPELL !',
  color: '#a259ff',
  duration: 999,
  init() {
    let done = false;
    const shapes = [
      'img/sort_feu.png',
      'img/sort_eau.png',
      'img/sort_spirale.png',
      'img/star.png',
      'img/eclair_timingbarre.png',
    ];
    const spellLen = Math.min(2 + Math.round(state.speed), 5);
    const spell = Array.from({ length: spellLen }, () => shapes[Math.floor(Math.random() * shapes.length)]);
    let phase = 'show';
    let idx2 = 0;

    const spellDisplay = makeDiv('', {
      position: 'absolute', top: '100px', left: '50%', transform: 'translateX(-50%)', display: 'flex',
      gap: '8px', pointerEvents: 'none',
    });
    uiLayer.appendChild(spellDisplay);

    const statusEl = makeDiv('', {
      position: 'absolute', bottom: '30px', left: '50%', transform: 'translateX(-50%)', fontFamily: FONT,
      fontSize: '18px', color: 'rgba(255,255,255,0.5)', pointerEvents: 'none',
    });
    statusEl.textContent = '🔮 Observe le sort...';
    uiLayer.appendChild(statusEl);

    function makeSpellImg(src, size) {
      const img = makeImg(
        src,
        `width:${size}px;height:${size}px;image-rendering:pixelated;display:block;pointer-events:none;`
      );
      return img;
    }

    function renderSpell(highlightIdx) {
      spellDisplay.innerHTML = '';
      spell.forEach((s, i) => {
        const dot = makeDiv('', {
          width: '52px',
          height: '52px',
          background:
            i === highlightIdx ? 'rgba(162,89,255,0.5)' : i < idx2 ? 'rgba(0,245,212,0.3)' : 'rgba(255,255,255,0.05)',
          border: `2px solid ${i === highlightIdx ? '#a259ff' : i < idx2 ? '#00f5d4' : 'rgba(255,255,255,0.1)'}`,
          borderRadius: '50%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          transition: 'background 0.1s',
          overflow: 'hidden',
        });
        if (phase === 'show' || i < idx2) {
          dot.appendChild(makeSpellImg(s, 36));
        } else {
          dot.style.fontSize = '22px';
          dot.textContent = '?';
          dot.style.color = 'rgba(255,255,255,0.4)';
          dot.style.fontFamily = FONT;
        }
        spellDisplay.appendChild(dot);
      });
    }

    async function showSpell() {
      for (let i = 0; i < spell.length; i++) {
        if (!state.active) return;
        renderSpell(i);
        await pause(Math.max(400, 700 / state.speed));
      }
      renderSpell(-1);
      await pause(300);
      phase = 'cast';
      statusEl.textContent = '🧙 Reproduis le sort !';
      renderSpell(-1);
      stopTimer();
      startTimer(Math.max(3, 5 / state.speed), () => {
        if (state.active && !done) endMiniGame(false);
      });

      shapes.forEach((s, i) => {
        const btn = makeDiv('', {
          position: 'absolute', width: '80px', height: '80px', left: px(60 + i * 97), top: '50%',
          transform: 'translateY(-50%)', background: 'rgba(255,255,255,0.06)',
          border: '2px solid rgba(162,89,255,0.3)', borderRadius: '50%', display: 'flex', alignItems: 'center',
          justifyContent: 'center', cursor: 'pointer', pointerEvents: 'all',
          transition: 'background 0.1s, transform 0.1s', overflow: 'hidden',
        });
        btn.appendChild(makeSpellImg(s, 52));
        btn.addEventListener('click', () => {
          if (done || !state.active || phase !== 'cast') return;
          btn.style.transform = 'translateY(-50%) scale(1.2)';
          later(() => (btn.style.transform = 'translateY(-50%) scale(1)'), 80);
          if (s === spell[idx2]) {
            idx2++;
            renderSpell(-1);
            if (idx2 >= spellLen) {
              done = true;
              endMiniGame(true);
            }
          } else {
            done = true;
            endMiniGame(false);
          }
        });
        uiLayer.appendChild(btn);
      });
    }

    renderSpell(-1);
    showSpell();
  },
});
// Marée Haute
MINIGAMES.push({
  instruction: 'GRIMPE !',
  touch: 'jump',
  touchTip: 'Flèches pour bouger, bouton pour sauter',
  color: '#3388ff',
  duration: 999,
  init() {
    let done = false;
    let waterStarted = false;

    let px = W / 2,
      py = 0,
      pvy = 0;
    const GRAVITY = 900;
    const JUMP_FORCE = 500;
    let grounded = true;

    let waterY = -GAME_H * 0.3;
    const WATER_SPEED = 70 * state.speed;

    let cameraY = 0;

    const platforms = [];
    let maxGenY = 0;

    function genPlatforms(from, to) {
      let y = from + 40;
      while (y < to) {
        const gapY = 35 + Math.random() * 45;
        const w = 90 + Math.random() * 80;
        const x = 20 + Math.random() * (W - 40 - w);
        platforms.push({ x, y, w });
        y += gapY;
      }
      maxGenY = to;
    }

    platforms.push({ x: 0, y: 0, w: W });
    genPlatforms(0, GAME_H * 5);

    const svg = makeSVGEl('svg');
    svg.setAttribute('width', W);
    svg.setAttribute('height', GAME_H);
    svg.style.cssText = 'position:absolute;top:0;left:0;pointer-events:none;overflow:visible;';
    gameArea.appendChild(svg);

    const defs = makeSVGEl('defs');
    const pattern = makeSVGEl('pattern');
    pattern.setAttribute('id', 'waterPattern');
    pattern.setAttribute('patternUnits', 'userSpaceOnUse');
    pattern.setAttribute('width', '96');
    pattern.setAttribute('height', '96');

    const patImg = makeSprite({ href: 'img/mer.png', width: '96', height: '96' });

    pattern.appendChild(patImg);
    defs.appendChild(pattern);
    svg.appendChild(defs);

    const waterBodyEl = makeSVGEl('rect', { x: 0, width: W, fill: 'rgba(0,80,220,0.7)' });
    svg.appendChild(waterBodyEl);

    const waterSurfaceEl = makeSVGEl('rect', { x: 0, width: W, height: 96, fill: 'url(#waterPattern)' });
    svg.appendChild(waterSurfaceEl);

    const PLAYER_W = 52,
      PLAYER_H = 52;
    const playerEl = makeSprite({ href: 'img/chockbar.png', width: PLAYER_W, height: PLAYER_H });
    playerEl.style.filter = 'drop-shadow(0 0 4px rgba(255,224,0,0.6))';
    svg.appendChild(playerEl);

    const platEls = new Map();
    const PLAT_IMG_H = 16;

    function toScreenY(worldY) {
      return GAME_H - (worldY - cameraY);
    }

    function syncPlatforms() {
      platforms.forEach((p, i) => {
        const sy = toScreenY(p.y);
        if (sy < -30 || sy > GAME_H + 30) {
          if (platEls.has(i)) {
            platEls.get(i).remove();
            platEls.delete(i);
          }
          return;
        }
        if (!platEls.has(i)) {
          const el = makeSprite({ href: 'img/plateforme.png', height: PLAT_IMG_H });
          svg.insertBefore(el, waterBodyEl);
          platEls.set(i, el);
        }
        const el = platEls.get(i);
        el.setAttribute('x', p.x);
        el.setAttribute('y', sy - 4);
        el.setAttribute('width', p.w);
        el.setAttribute('height', PLAT_IMG_H);
      });
    }

    const waterLabel = makeDiv('', {
      position: 'absolute', bottom: '36px', left: '50%', transform: 'translateX(-50%)', fontFamily: FONT,
      fontSize: '14px', color: 'rgba(100,160,255,0.7)', pointerEvents: 'none', whiteSpace: 'nowrap',
      transition: 'opacity 0.5s',
    });
    waterLabel.textContent = '💧 Grimpe ! La marée monte !';
    uiLayer.appendChild(waterLabel);

    function startWater() {
      if (waterStarted) return;
      waterStarted = true;
      waterLabel.textContent = '🌊 Vite !';
      waterLabel.style.color = '#ff6b35';
      later(() => {
        if (waterLabel.parentNode) waterLabel.style.opacity = '0';
      }, 1500);
      stopTimer();
      startTimer(8 / state.speed, () => {
        if (!done && state.active) {
          done = true;
          endMiniGame(true);
        }
      });
    }

    function jump() {
      if (grounded && !done && state.active) {
        pvy = JUMP_FORCE;
        grounded = false;
      }
    }
    on(gameArea, 'click', jump);

    let lastTs;
    let firstPlatformReached = false;

    function loop(ts) {
      if (!state.active || done) return;
      const dt = Math.min(frameDt(ts, lastTs), 0.05);
      lastTs = ts;

      if (keys['ArrowLeft'] || keys['KeyA']) px = Math.max(14, px - 220 * dt);
      if (keys['ArrowRight'] || keys['KeyD']) px = Math.min(W - 14, px + 220 * dt);
      if (keys['Space'] || keys['ArrowUp'] || keys['KeyW']) jump();

      pvy -= GRAVITY * dt;
      const prevPy = py;
      py += pvy * dt;

      if (waterStarted) waterY += WATER_SPEED * dt;

      if (py + GAME_H * 2 > maxGenY) {
        genPlatforms(maxGenY, maxGenY + GAME_H * 4);
      }

      grounded = false;
      // on ne se pose sur une plateforme qu'en retombant
      if (pvy <= 0) {
        for (const p of platforms) {
          if (px > p.x - 6 && px < p.x + p.w + 6 && prevPy >= p.y && py <= p.y) {
            py = p.y;
            pvy = 0;
            grounded = true;
            if (!firstPlatformReached && p.y > 0) {
              firstPlatformReached = true;
              startWater();
            }
            break;
          }
        }
      }

      if (py < waterY - 5) {
        done = true;
        endMiniGame(false);
        return;
      }

      const targetCam = py - GAME_H * 0.35;
      cameraY += (targetCam - cameraY) * Math.min(1, dt * 8);
      cameraY = Math.max(cameraY, waterY - 50);

      syncPlatforms();

      playerEl.setAttribute('x', px - PLAYER_W / 2);
      playerEl.setAttribute('y', toScreenY(py) - PLAYER_H);

      const sY = toScreenY(waterY);

      waterSurfaceEl.setAttribute('y', sY - 48);

      waterBodyEl.setAttribute('y', sY + 48);
      waterBodyEl.setAttribute('height', GAME_H - sY + 2000);

      nextFrame(loop);
    }

    nextFrame(loop);
  },
});

// Cuisto Dingo
MINIGAMES.push({
  instruction: 'ATTRAPE LES INGRÉDIENTS !',
  touch: 'move',
  touchTip: 'Glisse le doigt pour bouger le panier',
  color: '#ff6b35',
  // un peu plus de temps quand ça va vite
  get duration() {
    return state.speed > 1.5 ? Math.round(7 * (state.speed * 0.7)) : 7;
  },
  init() {
    let done = false;
    const recipe = ['img/carotte.png', 'img/oignon.png', 'img/pomme.png'];
    const bad = ['img/tetedemort.png', 'img/pierre.png'];
    let score = 0;
    const needed = 4;
    let lives = 3;
    let basketX = W / 2;
    const BASKET_Y = GAME_H - 55;
    const BASKET_W = 80;
    const items = [];
    let lastSpawn = 0;

    const svg = addSvgLayer();

    const basketEl = makeSprite({
      href: 'img/panier.png', width: '64', height: '64', x: basketX - 32, y: BASKET_Y - 32,
    });
    svg.appendChild(basketEl);

    const scoreEl = makeDiv('', {
      position: 'absolute', top: '16px', left: '50%', transform: 'translateX(-50%)', fontFamily: FONT,
      fontSize: '20px', color: '#ff6b35', pointerEvents: 'none',
    });
    scoreEl.textContent = `0/${needed}`;
    uiLayer.appendChild(scoreEl);

    const livesEl = makeDiv('', {
      position: 'absolute', top: '16px', right: '16px', display: 'flex', gap: '4px', alignItems: 'center',
      pointerEvents: 'none',
    });
    function updateLives() {
      livesEl.innerHTML = '';
      for (let i = 0; i < 3; i++) {
        const img = makeImg(
          'img/heart.png',
          `width:24px;height:24px;image-rendering:pixelated;opacity:${i < lives ? '1' : '0.2'};`
        );
        livesEl.appendChild(img);
      }
    }
    updateLives();
    uiLayer.appendChild(livesEl);

    function onMouseMove(e) {
      const rect = gameArea.getBoundingClientRect();
      basketX = Math.max(BASKET_W / 2, Math.min(W - BASKET_W / 2, (e.clientX - rect.left) / stageScale));
    }
    on(gameArea, 'mousemove', onMouseMove);

    let lastTs;
    function loop(ts) {
      if (!state.active || done) return;
      const dt = frameDt(ts, lastTs);
      lastTs = ts;

      if (keys['ArrowLeft'] || keys['KeyA']) basketX = Math.max(BASKET_W / 2, basketX - 300 * dt);
      if (keys['ArrowRight'] || keys['KeyD']) basketX = Math.min(W - BASKET_W / 2, basketX + 300 * dt);

      const spawnInterval = Math.max(250, 600 - state.speed * 120);

      if (ts - lastSpawn > spawnInterval) {
        lastSpawn = ts;
        const isGood = Math.random() < 0.6;
        const pool = isGood ? recipe : bad;
        const src = pool[Math.floor(Math.random() * pool.length)];
        const x = 30 + Math.random() * (W - 60);

        const imgEl = makeSprite({ href: src, width: '40', height: '40', x: x - 20, y: '-50' });
        svg.insertBefore(imgEl, basketEl);

        items.push({ el: imgEl, x, y: -50, good: isGood, speed: (120 + Math.random() * 80) * state.speed });
      }

      for (let i = items.length - 1; i >= 0; i--) {
        const item = items[i];
        item.y += item.speed * dt;
        item.el.setAttribute('y', item.y - 20);

        if (item.y > BASKET_Y - 10 && item.y < BASKET_Y + 20 && Math.abs(item.x - basketX) < BASKET_W / 2 + 10) {
          item.el.remove();
          items.splice(i, 1);
          if (item.good) {
            score++;
            scoreEl.textContent = `${score}/${needed}`;
            if (score >= needed) {
              done = true;
              endMiniGame(true);
              return;
            }
          } else {
            lives--;
            updateLives();
            if (lives <= 0) {
              done = true;
              endMiniGame(false);
              return;
            }
          }
          continue;
        }
        if (item.y > GAME_H + 20) {
          item.el.remove();
          items.splice(i, 1);
        }
      }

      basketEl.setAttribute('x', basketX - 32);

      nextFrame(loop);
    }
    nextFrame(loop);
  },
});

// Chasse aux Fantômes
MINIGAMES.push({
  instruction: 'CHASSE LES FANTÔMES !',
  color: '#a259ff',
  duration: 6,
  init() {
    let done = false;
    let score = 0;
    const needed = 4;
    let active = [];

    const scoreEl = makeDiv('', {
      position: 'absolute', top: '16px', left: '50%', transform: 'translateX(-50%)', fontFamily: FONT,
      fontSize: '24px', color: '#a259ff', textShadow: '0 0 12px rgba(162,89,255,0.6)', pointerEvents: 'none',
    });
    scoreEl.textContent = `0/${needed}`;
    uiLayer.appendChild(scoreEl);

    function spawnGhost() {
      if (done || !state.active) return;
      const x = 60 + Math.random() * (W - 120);
      const y = 60 + Math.random() * (GAME_H - 140);

      const size = 75;

      const el = makeDiv('', {
        position: 'absolute', width: px(size), height: px(size), left: px(x - size / 2), top: px(y - size / 2),
        cursor: 'pointer', pointerEvents: 'all', zIndex: '10', transition: 'opacity 0.15s, transform 0.15s',
        animation: 'ghostFloat 1s ease-in-out infinite alternate',
      });

      const img = makeImg(
        'img/fantome.png',
        'width:100%;height:100%;display:block;pointer-events:none;image-rendering:pixelated;'
      );
      el.appendChild(img);

      gameArea.appendChild(el);
      const ghost = { el, alive: true };
      active.push(ghost);

      el.addEventListener('click', () => {
        if (done || !state.active || !ghost.alive) return;
        ghost.alive = false;

        el.style.animation = 'none';
        el.style.transform = 'scale(1.3)';
        el.style.opacity = '0';

        later(() => el.remove(), 150);
        active = active.filter(g => g !== ghost);
        score++;
        scoreEl.textContent = `${score}/${needed}`;
        if (score >= needed) {
          done = true;
          endMiniGame(true);
          return;
        }
        later(spawnGhost, 200 + Math.random() * 300);
      });

      const lifespan = Math.max(600, 1400 / state.speed);
      later(() => {
        if (!ghost.alive) return;
        ghost.alive = false;
        el.style.opacity = '0';
        later(() => el.remove(), 150);
        active = active.filter(g => g !== ghost);
        if (!done) later(spawnGhost, 200);
      }, lifespan);
    }

    const count = Math.min(2, Math.round(state.speed));
    for (let i = 0; i < count; i++) later(() => spawnGhost(), i * 300);
  },
});

// Équation
MINIGAMES.push({
  instruction: 'TROUVE X !',
  color: '#00f5d4',
  duration: 5,
  init() {
    let done = false;
    const ops = [
      {
        gen: () => {
          const a = Math.floor(Math.random() * 8) + 1,
            b = Math.floor(Math.random() * 8) + 1;
          return { text: `${a} + X = ${a + b}`, x: b };
        },
      },
      {
        gen: () => {
          const a = Math.floor(Math.random() * 5) + 2,
            b = Math.floor(Math.random() * 5) + 1;
          return { text: `${a} × X = ${a * b}`, x: b };
        },
      },
      {
        gen: () => {
          const b = Math.floor(Math.random() * 8) + 1,
            res = Math.floor(Math.random() * 8) + b + 1;
          return { text: `X - ${b} = ${res - b}`, x: res };
        },
      },
    ];
    const op = ops[Math.floor(Math.random() * ops.length)];
    const { text, x } = op.gen();

    const choices4 = [x];
    const used = new Set([x]);
    while (choices4.length < 4) {
      const r = x + Math.floor(Math.random() * 8) - 4;
      if (r > 0 && !used.has(r)) {
        used.add(r);
        choices4.push(r);
      }
    }
    for (let i = choices4.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [choices4[i], choices4[j]] = [choices4[j], choices4[i]];
    }

    const eqEl = makeDiv('', {
      position: 'absolute', left: '50%', top: '32%', transform: 'translate(-50%,-50%)', fontFamily: FONT,
      fontSize: '46px', color: '#00f5d4', textShadow: '0 0 16px rgba(0,245,212,0.6)', pointerEvents: 'none',
      whiteSpace: 'nowrap',
    });
    eqEl.textContent = text;
    uiLayer.appendChild(eqEl);

    choices4.forEach((v, i) => {
      const col = i % 2,
        row = Math.floor(i / 2);
      const btn = makeDiv('num-btn', {
        width: '110px', height: '80px', left: px(140 + col * 170), top: px(210 + row * 100), fontSize: '36px',
      });
      btn.textContent = v;
      btn.addEventListener('click', () => {
        if (done || !state.active) return;
        done = true;
        endMiniGame(v === x);
      });
      uiLayer.appendChild(btn);
    });
  },
});

// Résonance
MINIGAMES.push({
  instruction: 'SYNCHRONISE !',
  touch: 'space',
  touchTip: "Touche l'écran quand les boules sont synchro",
  color: '#ff3cac',
  duration: 6,
  init() {
    let done = false;
    const speedFactor = 0.5;
    const freq1 = 1.2 + Math.random() * 0.6;
    const freq2 = freq1 + 0.3 + Math.random() * 0.4;
    let t2 = 0;

    const svg = addSvgLayer();

    const CY1 = GAME_H * 0.33,
      CY2 = GAME_H * 0.6;
    const AMP = 55,
      PTS = 60;
    const DOT_SIZE = 28;

    function wavePath(cy, freq, phase) {
      const pts = Array.from({ length: PTS }, (_, i) => {
        const x = (i / (PTS - 1)) * W;
        const y = cy + AMP * Math.sin(2 * Math.PI * freq * (i / (PTS - 1) - 0.5) + phase);
        return `${i === 0 ? 'M' : 'L'} ${x} ${y}`;
      });
      return pts.join(' ');
    }

    const wave1El = makeSVGEl('path', {
      fill: 'none', stroke: '#ff3cac', 'stroke-width': '3', 'stroke-linecap': 'round',
    });
    const wave2El = makeSVGEl('path', {
      fill: 'none', stroke: '#00f5d4', 'stroke-width': '3', 'stroke-linecap': 'round',
    });
    svg.appendChild(wave1El);
    svg.appendChild(wave2El);

    const dot1 = makeSprite({ href: 'img/bullet_pink.png', width: DOT_SIZE, height: DOT_SIZE });
    dot1.style.filter = 'drop-shadow(0 0 8px #ff3cac)';
    svg.appendChild(dot1);

    const dot2 = makeSprite({ href: 'img/bullet_cyan.png', width: DOT_SIZE, height: DOT_SIZE });
    dot2.style.filter = 'drop-shadow(0 0 8px #00f5d4)';
    svg.appendChild(dot2);

    const matchEl = makeDiv('', {
      position: 'absolute', top: '24px', left: '50%', transform: 'translateX(-50%)', fontFamily: FONT,
      fontSize: '18px', color: 'rgba(255,255,255,0.3)', pointerEvents: 'none', transition: 'color 0.1s',
    });
    matchEl.textContent = 'Synchro : 0%';
    uiLayer.appendChild(matchEl);

    const syncBtn = makeDiv('timing-press-btn', {
      width: '180px', height: '70px', background: 'linear-gradient(135deg,#ff3cac,#a259ff)', left: '50%',
      bottom: '40px', top: 'auto', transform: 'translateX(-50%)', fontSize: '20px', borderRadius: '14px',
      fontFamily: FONT, color: 'white', pointerEvents: 'all', cursor: 'pointer', border: 'none',
      display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: '0 4px 0 rgba(0,0,0,0.3)',
    });
    syncBtn.textContent = '⚡ SYNC !';
    uiLayer.appendChild(syncBtn);

    let lastTs;
    function loop(ts) {
      if (!state.active || done) return;
      const dt = frameDt(ts, lastTs);
      lastTs = ts;
      t2 += dt * speedFactor;

      const phase1 = 2 * Math.PI * freq1 * t2;
      const phase2 = 2 * Math.PI * freq2 * t2;
      wave1El.setAttribute('d', wavePath(CY1, freq1, phase1));
      wave2El.setAttribute('d', wavePath(CY2, freq2, phase2));

      const dotX = W / 2;
      const y1 = CY1 + AMP * Math.sin(phase1);
      const y2 = CY2 + AMP * Math.sin(phase2);

      dot1.setAttribute('x', dotX - DOT_SIZE / 2);
      dot1.setAttribute('y', y1 - DOT_SIZE / 2);
      dot2.setAttribute('x', dotX - DOT_SIZE / 2);
      dot2.setAttribute('y', y2 - DOT_SIZE / 2);

      // 100% quand les deux boules sont à la même hauteur sur leur courbe
      const synchro = 1 - Math.abs(Math.sin(phase1) - Math.sin(phase2)) / 2;
      const pct = Math.round(synchro * 100);
      matchEl.textContent = `Synchro : ${pct}%`;
      matchEl.style.color = pct > 80 ? '#00f5d4' : pct > 50 ? '#ffe000' : 'rgba(255,255,255,0.3)';

      dot1.style.filter = `drop-shadow(0 0 ${6 + synchro * 12}px #ff3cac)`;
      dot2.style.filter = `drop-shadow(0 0 ${6 + synchro * 12}px #00f5d4)`;

      nextFrame(loop);
    }
    nextFrame(loop);

    function check() {
      if (done || !state.active) return;

      const phase1 = 2 * Math.PI * freq1 * t2;
      const phase2 = 2 * Math.PI * freq2 * t2;
      const synchro = 1 - Math.abs(Math.sin(phase1) - Math.sin(phase2)) / 2;
      done = true;
      endMiniGame(synchro > 0.8);
    }

    syncBtn.addEventListener('click', check);
    onSpace(check);
  },
});
// Montre l'Heure
MINIGAMES.push({
  instruction: 'QUELLE HEURE EST-IL ?',
  color: '#00f5d4',
  duration: 4,
  init() {
    let done = false;

    const clocks = [
      { file: 'img/heure_0h.png', text: '0h00' },
      { file: 'img/heure_0h15.png', text: '0h15' },
      { file: 'img/heure_3h.png', text: '3h00' },
      { file: 'img/heure_3h45.png', text: '3h45' },
      { file: 'img/heure_3h52.png', text: '3h52' },
      { file: 'img/heure_6h15.png', text: '6h15' },
      { file: 'img/heure_6h30.png', text: '6h30' },
    ];

    const correct = clocks[Math.floor(Math.random() * clocks.length)];

    const clockImg = makeImg(
      correct.file,
      'position:absolute;width:180px;height:auto;image-rendering:pixelated;left:50%;top:30px;transform:translateX(-50%);filter:drop-shadow(0 0 12px rgba(0,245,212,0.5));'
    );
    gameArea.appendChild(clockImg);

    const allTimes = [];
    for (let h = 0; h < 12; h++) {
      for (const m of [0, 15, 30, 45]) {
        const t = m === 0 ? `${h}h00` : `${h}h${m < 10 ? '0' + m : m}`;
        if (t !== correct.text) allTimes.push(t);
      }
    }
    for (let i = allTimes.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [allTimes[i], allTimes[j]] = [allTimes[j], allTimes[i]];
    }
    const choices = [correct.text, allTimes[0], allTimes[1], allTimes[2]];
    for (let i = choices.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [choices[i], choices[j]] = [choices[j], choices[i]];
    }

    choices.forEach((ch, i) => {
      const col = i % 2,
        row = Math.floor(i / 2);
      const btn = makeDiv('num-btn', {
        width: '120px', height: '70px', left: px(130 + col * 170), top: px(260 + row * 90), fontSize: '22px',
        fontFamily: FONT,
      });
      btn.textContent = ch;
      btn.addEventListener('click', () => {
        if (done || !state.active) return;
        done = true;
        endMiniGame(ch === correct.text);
      });
      uiLayer.appendChild(btn);
    });
  },
});

// Empile
MINIGAMES.push({
  instruction: 'EMPILE LES BLOCS !',
  touch: 'space',
  touchTip: "Touche l'écran pour poser le bloc",
  color: '#ffe000',
  duration: 8,
  init() {
    let done = false;
    const BLOCK_H = 44,
      BLOCK_BASE_W = 92;
    const blocks = [{ x: W / 2, w: BLOCK_BASE_W, y: GAME_H - 40 }];
    let currentW = BLOCK_BASE_W;
    let spawnSide = Math.random() < 0.5 ? -1 : 1;
    let currentX = 60;
    let currentDir = 1;
    let speed = 300 + state.speed * 40;
    let needed3 = Math.min(5 + Math.round(state.speed), 7);
    let stacked = 0;
    let clipIdCounter = 0;

    const svg = addSvgLayer();

    const defs = makeSVGEl('defs');
    svg.appendChild(defs);

    function makeBrick(x, y, w, moving) {
      const id = 'bclip_' + clipIdCounter++;

      const clip = makeSVGEl('clipPath');
      clip.setAttribute('id', id);
      const rect = makeSVGEl('rect');
      rect.setAttribute('x', x);
      rect.setAttribute('y', y);
      rect.setAttribute('width', w);
      rect.setAttribute('height', BLOCK_H);
      clip.appendChild(rect);
      defs.appendChild(clip);

      const img = makeSprite({
        href: 'img/brique.png', width: BLOCK_BASE_W, height: BLOCK_H, x: x, y: y, 'clip-path': `url(#${id})`,
      });
      img.style.filter = moving
        ? 'drop-shadow(0 0 8px rgba(255,107,53,0.9))'
        : 'drop-shadow(0 0 6px rgba(255,224,0,0.5))';

      return { img, clip, rect };
    }

    const base = makeBrick(W / 2 - BLOCK_BASE_W / 2, GAME_H - 40 - BLOCK_H, BLOCK_BASE_W, false);
    svg.appendChild(base.img);
    const blockEls = [base];

    const moving = makeBrick(currentX, GAME_H - 40 - BLOCK_H * 3, currentW, true);
    svg.appendChild(moving.img);

    const scoreEl = makeDiv('', {
      position: 'absolute', top: '18px', left: '50%', transform: 'translateX(-50%)', fontFamily: FONT,
      fontSize: '20px', color: '#ffe000', pointerEvents: 'none',
    });
    scoreEl.textContent = `0/${needed3}`;
    uiLayer.appendChild(scoreEl);

    addHint('ESPACE ou CLIC pour poser le bloc');

    function drop() {
      if (done || !state.active) return;
      const lastBlock = blocks[blocks.length - 1];

      // on ne garde que la partie posée sur le bloc du dessous
      const overlap_left = Math.max(currentX, lastBlock.x - lastBlock.w / 2);
      const overlap_right = Math.min(currentX + currentW, lastBlock.x + lastBlock.w / 2);
      const newW = overlap_right - overlap_left;

      if (newW <= 0) {
        done = true;
        endMiniGame(false);
        return;
      }

      const newX = overlap_left;
      const newY = lastBlock.y - BLOCK_H;
      blocks.push({ x: newX + newW / 2, w: newW, y: newY });

      const b = makeBrick(newX, newY - BLOCK_H, newW, false);
      svg.insertBefore(b.img, moving.img);
      blockEls.push(b);

      stacked++;
      scoreEl.textContent = `${stacked}/${needed3}`;
      if (stacked >= needed3) {
        done = true;
        endMiniGame(true);
        return;
      }

      currentW = Math.max(40, newW - 2);
      spawnSide *= -1;
      if (spawnSide === -1) {
        currentX = 20;
        currentDir = 1;
      } else {
        currentX = W - 20 - currentW;
        currentDir = -1;
      }
      speed += 50;

      const newMovingY = newY - BLOCK_H * 2;
      moving.img.setAttribute('y', newMovingY);
      moving.rect.setAttribute('y', newMovingY);
      moving.rect.setAttribute('width', currentW);
      moving.img.setAttribute('x', currentX);
      moving.rect.setAttribute('x', currentX);
    }

    on(gameArea, 'click', drop);
    on(document, 'keydown', function kd(e) {
      if (e.code === 'Space' && !e.repeat) drop();
    });

    let lastTs;
    function loop(ts) {
      if (!state.active || done) return;
      const dt = frameDt(ts, lastTs);
      lastTs = ts;
      const topBlock = blocks[blocks.length - 1];
      currentX += currentDir * speed * dt;
      if (currentX + currentW > W - 20) {
        currentX = W - 20 - currentW;
        currentDir = -1;
      }
      if (currentX < 20) {
        currentX = 20;
        currentDir = 1;
      }

      moving.img.setAttribute('x', currentX);
      moving.rect.setAttribute('x', currentX);
      moving.img.setAttribute('y', topBlock.y - BLOCK_H * 2);
      moving.rect.setAttribute('y', topBlock.y - BLOCK_H * 2);

      nextFrame(loop);
    }
    nextFrame(loop);
  },
});

// Balance Cosmique
MINIGAMES.push({
  instruction: 'ÉQUILIBRE LA BALANCE !',
  color: '#ffe000',
  duration: 6,
  init() {
    let done = false;
    let leftWeight = Math.floor(Math.random() * 5) + 1;
    let rightWeight = Math.floor(Math.random() * 5) + 1;
    while (leftWeight === rightWeight) rightWeight = Math.floor(Math.random() * 5) + 1;

    const svg = addSvgLayer();

    const PIVOT_X = W / 2,
      PIVOT_Y = 180;
    const BEAM_LEN = 180;
    const BAL_W = 128,
      BAL_H = 124;
    const PIERRE_W = 32,
      PIERRE_H = 32;

    const stemEl = makeSVGEl('line', {
      x1: PIVOT_X, y1: PIVOT_Y + BAL_H * 0.5, x2: PIVOT_X, y2: GAME_H - 60, stroke: 'rgba(255,255,255,0.15)',
      'stroke-width': '3',
    });
    svg.appendChild(stemEl);

    const beamEl = makeSprite({
      href: 'img/balance.png', width: BAL_W, height: BAL_H, x: PIVOT_X - BAL_W / 2, y: PIVOT_Y - BAL_H / 2,
    });
    beamEl.style.filter = 'drop-shadow(0 0 8px rgba(255,224,0,0.5))';
    svg.appendChild(beamEl);

    const leftPierres = [];
    const rightPierres = [];

    function clearPierres(arr) {
      arr.forEach(el => el.remove());
      arr.length = 0;
    }

    function buildPierres(arr, count, plateX, plateY) {
      for (let i = 0; i < count; i++) {
        const img = makeSprite({ href: 'img/pierre.png', width: PIERRE_W, height: PIERRE_H });
        img.style.filter = 'drop-shadow(0 0 4px rgba(255,255,255,0.3))';
        const offsetX = (i - (count - 1) / 2) * (PIERRE_W + 4);
        img.setAttribute('x', plateX + offsetX - PIERRE_W / 2);
        img.setAttribute('y', plateY - PIERRE_H - 4);
        svg.appendChild(img);
        arr.push(img);
      }
    }

    function updateBalance() {
      const diff = rightWeight - leftWeight;
      const angle = Math.max(-25, Math.min(25, diff * 5));
      const rad = (angle * Math.PI) / 180;

      const lx = PIVOT_X - BEAM_LEN * Math.cos(rad);
      const ly = PIVOT_Y - BEAM_LEN * Math.sin(rad);
      const rx = PIVOT_X + BEAM_LEN * Math.cos(rad);
      const ry = PIVOT_Y + BEAM_LEN * Math.sin(rad);

      beamEl.setAttribute('transform', `rotate(${angle}, ${PIVOT_X}, ${PIVOT_Y})`);

      clearPierres(leftPierres);
      clearPierres(rightPierres);
      buildPierres(leftPierres, leftWeight, lx, ly);
      buildPierres(rightPierres, rightWeight, rx, ry);
    }
    updateBalance();

    [false, true].forEach(isRight => {
      const bx = isRight ? W - 130 : 20;

      const addBtn = makeDiv('', {
        position: 'absolute', width: '50px', height: '50px', left: px(bx), top: '310px', cursor: 'pointer',
        pointerEvents: 'all', display: 'flex', alignItems: 'center', justifyContent: 'center',
        background: 'none', border: 'none',
      });
      const addImg = makeImg(
        'img/plus.png',
        'width:50px;height:50px;image-rendering:pixelated;display:block;pointer-events:none;transition:filter 0.1s;'
      );
      addBtn.appendChild(addImg);

      const remBtn = makeDiv('', {
        position: 'absolute', width: '50px', height: '50px', left: px(bx + 64), top: '310px', cursor: 'pointer',
        pointerEvents: 'all', display: 'flex', alignItems: 'center', justifyContent: 'center',
        background: 'none', border: 'none',
      });
      const remImg = makeImg(
        'img/moins.png',
        'width:50px;height:50px;image-rendering:pixelated;display:block;pointer-events:none;transition:filter 0.1s;'
      );
      remBtn.appendChild(remImg);

      addBtn.addEventListener(
        'mouseenter',
        () => (addImg.style.filter = 'brightness(1.4) drop-shadow(0 0 8px rgba(0,245,212,0.8))')
      );
      addBtn.addEventListener('mouseleave', () => (addImg.style.filter = ''));
      remBtn.addEventListener(
        'mouseenter',
        () => (remImg.style.filter = 'brightness(1.4) drop-shadow(0 0 8px rgba(255,60,172,0.8))')
      );
      remBtn.addEventListener('mouseleave', () => (remImg.style.filter = ''));

      uiLayer.appendChild(addBtn);
      uiLayer.appendChild(remBtn);

      addBtn.addEventListener('click', () => {
        if (done || !state.active) return;
        if (isRight) rightWeight = Math.min(8, rightWeight + 1);
        else leftWeight = Math.min(8, leftWeight + 1);
        addImg.style.transform = 'scale(0.88)';
        later(() => (addImg.style.transform = 'scale(1)'), 80);
        updateBalance();
      });

      remBtn.addEventListener('click', () => {
        if (done || !state.active) return;
        if (isRight) rightWeight = Math.max(1, rightWeight - 1);
        else leftWeight = Math.max(1, leftWeight - 1);
        remImg.style.transform = 'scale(0.88)';
        later(() => (remImg.style.transform = 'scale(1)'), 80);
        updateBalance();
      });
    });

    [
      ['Gauche', 20],
      ['Droite', W - 133],
    ].forEach(([txt, x]) => {
      const el = makeDiv('', {
        position: 'absolute', left: px(x), top: '285px', width: '120px', fontFamily: FONT, fontSize: '13px',
        color: 'rgba(255,255,255,0.3)', textAlign: 'center', pointerEvents: 'none',
      });
      el.textContent = txt;
      uiLayer.appendChild(el);
    });

    const checkBtn = makeDiv('timing-press-btn', {
      width: '160px', height: '60px', background: 'linear-gradient(135deg,#ffe000,#ff6b35)', left: '50%',
      bottom: '40px', top: 'auto', transform: 'translateX(-50%)', fontSize: '18px', borderRadius: '12px',
      fontFamily: FONT, color: 'white', pointerEvents: 'all', cursor: 'pointer', border: 'none',
      display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: '0 4px 0 rgba(0,0,0,0.3)',
    });
    checkBtn.textContent = 'Vérifier !';
    uiLayer.appendChild(checkBtn);
    checkBtn.addEventListener('click', () => {
      if (done || !state.active) return;
      done = true;
      endMiniGame(leftWeight === rightWeight);
    });

    addHint("+/− sur chaque côté jusqu'à l'équilibre");
  },
});

// Karaoké Silencieux
MINIGAMES.push({
  instruction: 'CHANTE LA MÉLODIE !',
  color: '#ff6b35',
  duration: 999,
  init() {
    let done = false;
    const notes = ['1', '2', '3', '4', '5', '6', '7'];
    const colors6 = ['#ff3cac', '#ff6b35', '#ffe000', '#33dd66', '#00f5d4', '#3388ff', '#a259ff'];
    const melodyLen = Math.min(3 + Math.round(state.speed), 6);
    const melody = Array.from({ length: melodyLen }, () => Math.floor(Math.random() * notes.length));
    let phase2 = 'show',
      idx3 = 0;

    const btns5 = notes.map((note, i) => {
      const angle = (i / notes.length) * 2 * Math.PI - Math.PI / 2;
      const r = 110;
      const cx = W / 2 + Math.cos(angle) * r,
        cy = GAME_H / 2 + Math.sin(angle) * r;
      const btn = makeDiv('', {
        position: 'absolute', width: '56px', height: '56px', left: px(cx - 28), top: px(cy - 28),
        background: 'none', border: 'none', borderRadius: '50%', display: 'flex', alignItems: 'center',
        justifyContent: 'center', cursor: 'pointer', pointerEvents: 'none',
        transition: 'transform 0.1s, box-shadow 0.1s',
      });
      const noteImg = makeImg(
        `img/rond_${note}.png`,
        'width:40px;height:40px;image-rendering:pixelated;display:block;pointer-events:none;'
      );
      btn.appendChild(noteImg);
      btn.dataset.noteIdx = i;
      uiLayer.appendChild(btn);
      return btn;
    });

    const statusEl2 = makeDiv('', {
      position: 'absolute', top: '18px', left: '50%', transform: 'translateX(-50%)', fontFamily: FONT,
      fontSize: '18px', color: 'rgba(255,255,255,0.5)', pointerEvents: 'none',
    });
    statusEl2.textContent = '🎵 Écoute...';
    uiLayer.appendChild(statusEl2);

    async function showMelody() {
      await pause(300);
      for (let i = 0; i < melody.length; i++) {
        if (!state.active) return;
        const ni = melody[i];
        btns5[ni].querySelector('img').style.filter = `brightness(1.8) drop-shadow(0 0 12px ${colors6[ni]})`;
        btns5[ni].style.transform = 'scale(1.25)';
        await pause(Math.max(300, 550 / state.speed));
        btns5[ni].querySelector('img').style.filter = 'none';
        btns5[ni].style.transform = 'scale(1)';
        await pause(150);
      }
      phase2 = 'play';
      statusEl2.textContent = '🎤 À toi !';
      btns5.forEach(b => {
        b.style.pointerEvents = 'all';
        b.style.cursor = 'pointer';
      });
      stopTimer();
      startTimer(Math.max(3, 5 / state.speed), () => {
        if (state.active && !done) endMiniGame(false);
      });
    }

    showMelody();

    btns5.forEach((btn, i) => {
      btn.addEventListener('click', () => {
        if (done || !state.active || phase2 !== 'play') return;
        btn.style.transform = 'scale(1.2)';
        btn.querySelector('img').style.filter = `brightness(1.5) drop-shadow(0 0 8px ${colors6[i]})`;
        later(() => {
          btn.style.transform = 'scale(1)';
          btn.querySelector('img').style.filter = 'none';
        }, 80);
        if (i === melody[idx3]) {
          idx3++;
          if (idx3 >= melodyLen) {
            done = true;
            endMiniGame(true);
          }
        } else {
          done = true;
          endMiniGame(false);
        }
      });
    });
  },
});

// Robot
MINIGAMES.push({
  instruction: 'PROGRAMME LE ROBOT !',
  color: '#00f5d4',
  duration: 10,
  init() {
    let done = false;
    const GRID = 6,
      CELL2 = 50;
    const OX3 = (W - GRID * CELL2) / 2,
      OY3 = 34;

    let rx = 0,
      ry = Math.floor(Math.random() * GRID);
    let gx = GRID - 1,
      gy = Math.floor(Math.random() * GRID);
    while (gy === ry) gy = Math.floor(Math.random() * GRID);

    const CMDS = [
      { label: '→', dx: 1, dy: 0, rot: 0 },
      { label: '←', dx: -1, dy: 0, rot: 180 },
      { label: '↑', dx: 0, dy: -1, rot: -90 },
      { label: '↓', dx: 0, dy: 1, rot: 90 },
    ];
    let program = [];
    let running = false;
    const MAX_CMDS = Math.min(3 + Math.round(state.speed), 6);

    for (let r = 0; r < GRID; r++)
      for (let c = 0; c < GRID; c++) {
        const el = makeDiv('', {
          position: 'absolute', width: px(CELL2 - 2), height: px(CELL2 - 2), left: px(OX3 + c * CELL2 + 1),
          top: px(OY3 + r * CELL2 + 1), background: 'rgba(255,255,255,0.02)',
          border: '1px solid rgba(255,255,255,0.06)', borderRadius: '6px', pointerEvents: 'none',
        });
        uiLayer.appendChild(el);
      }

    const robotEl = makeDiv('', {
      position: 'absolute', width: '40px', height: '40px', zIndex: '10', pointerEvents: 'none',
      transition: 'left 0.15s, top 0.15s',
    });
    const lapinImg = makeImg('img/lapin.png', 'width:40px;height:40px;image-rendering:pixelated;display:block;');
    robotEl.appendChild(lapinImg);
    uiLayer.appendChild(robotEl);

    const goalEl = makeDiv('', {
      position: 'absolute', width: '36px', height: '36px', zIndex: '5', pointerEvents: 'none',
    });
    const carotteImg = makeImg('img/carotte.png', 'width:36px;height:36px;image-rendering:pixelated;display:block;');
    goalEl.appendChild(carotteImg);
    uiLayer.appendChild(goalEl);

    function updatePos() {
      robotEl.style.left = px(OX3 + rx * CELL2 + CELL2 / 2 - 20);
      robotEl.style.top = px(OY3 + ry * CELL2 + CELL2 / 2 - 20);
      goalEl.style.left = px(OX3 + gx * CELL2 + CELL2 / 2 - 18);
      goalEl.style.top = px(OY3 + gy * CELL2 + CELL2 / 2 - 18);
    }
    updatePos();

    const progDisplay = makeDiv('', {
      position: 'absolute', left: '50%', bottom: '80px', transform: 'translateX(-50%)', display: 'flex',
      gap: '8px', alignItems: 'center', pointerEvents: 'none',
    });
    uiLayer.appendChild(progDisplay);

    function updateProgDisplay() {
      progDisplay.innerHTML = '';
      for (let i = 0; i < MAX_CMDS; i++) {
        const slot = makeDiv('', {
          width: '44px', height: '44px', borderRadius: '8px',
          background: i < program.length ? 'rgba(0,245,212,0.3)' : 'rgba(255,255,255,0.05)',
          border: `2px solid ${i < program.length ? '#00f5d4' : 'rgba(255,255,255,0.1)'}`, display: 'flex',
          alignItems: 'center', justifyContent: 'center', overflow: 'hidden',
        });
        if (i < program.length) {
          const cmd = CMDS.find(c => c.label === program[i]);
          const img = makeImg(
            'img/flechedirectionnelle.png',
            `width:28px;height:28px;object-fit:contain;image-rendering:pixelated;display:block;transform:rotate(${cmd.rot}deg);`
          );
          slot.appendChild(img);
        }
        progDisplay.appendChild(slot);
      }
    }
    updateProgDisplay();

    CMDS.forEach((cmd, i) => {
      const btn = makeDiv('', {
        position: 'absolute', width: '52px', height: '52px', left: px(80 + i * 82), bottom: '20px',
        background: 'rgba(255,255,255,0.08)', border: '2px solid rgba(255,255,255,0.15)', borderRadius: '10px',
        display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer',
        pointerEvents: 'all', transition: 'background 0.1s', overflow: 'hidden',
      });
      const arrowImg = makeImg(
        'img/flechedirectionnelle.png',
        `width:32px;height:32px;object-fit:contain;image-rendering:pixelated;display:block;transform:rotate(${cmd.rot}deg);pointer-events:none;`
      );
      btn.appendChild(arrowImg);

      btn.addEventListener('mouseenter', () => (btn.style.background = 'rgba(255,255,255,0.16)'));
      btn.addEventListener('mouseleave', () => (btn.style.background = 'rgba(255,255,255,0.08)'));
      btn.addEventListener('click', () => {
        if (done || !state.active || running || program.length >= MAX_CMDS) return;
        program.push(cmd.label);
        updateProgDisplay();
      });
      uiLayer.appendChild(btn);
    });

    const runBtn = makeDiv('timing-press-btn', {
      width: '80px', height: '52px', background: 'linear-gradient(135deg,#00f5d4,#3388ff)', right: '20px',
      bottom: '20px', left: 'auto', top: 'auto', transform: 'none', fontSize: '16px', borderRadius: '10px',
      fontFamily: FONT, color: 'white', pointerEvents: 'all', cursor: 'pointer', border: 'none',
      display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: '0 3px 0 rgba(0,0,0,0.3)',
    });
    runBtn.textContent = '▶ GO';
    uiLayer.appendChild(runBtn);

    const resetBtn = makeDiv('timing-press-btn', {
      width: '52px', height: '52px', background: 'rgba(255,60,172,0.2)', right: '108px', bottom: '20px',
      left: 'auto', top: 'auto', transform: 'none', fontSize: '18px', borderRadius: '10px', fontFamily: FONT,
      color: '#ff3cac', pointerEvents: 'all', cursor: 'pointer', border: '2px solid rgba(255,60,172,0.3)',
      display: 'flex', alignItems: 'center', justifyContent: 'center',
    });
    resetBtn.textContent = '↺';
    resetBtn.addEventListener('click', () => {
      if (running) return;
      program = [];
      updateProgDisplay();
    });
    uiLayer.appendChild(resetBtn);

    runBtn.addEventListener('click', async () => {
      if (done || !state.active || running || program.length === 0) return;
      running = true;
      let simX = rx,
        simY = ry;
      for (const label of program) {
        if (!state.active) return;
        const cmd = CMDS.find(c => c.label === label);
        simX = Math.max(0, Math.min(GRID - 1, simX + cmd.dx));
        simY = Math.max(0, Math.min(GRID - 1, simY + cmd.dy));
        rx = simX;
        ry = simY;
        updatePos();
        await pause(200);
      }
      running = false;
      if (rx === gx && ry === gy) {
        done = true;
        endMiniGame(true);
      } else {
        program = [];
        updateProgDisplay();
      }
    });

    const hint = makeDiv('', {
      position: 'absolute', top: '18px', left: '50%', transform: 'translateX(-50%)', fontSize: '12px',
      color: 'rgba(255,255,255,0.3)', pointerEvents: 'none', whiteSpace: 'nowrap',
    });
    hint.textContent = `Programme ${MAX_CMDS} instructions max, puis GO`;
    uiLayer.appendChild(hint);
  },
});

// ===== BOSS =====
// Il arrive tous les 10 mini-jeux

const BOSS_GAME = {
  instruction: '⚡ BATS LE BOSS !',
  touch: 'fire',
  touchTip: 'Flèches pour bouger, maintiens TIR',
  color: '#ff3cac',
  duration: 18,
  init() {
    playTrack('boss');
    let done = false,
      hits = 0;
    const HP = 5;
    const pSize = 48;
    let ppx = W / 2,
      ppy = GAME_H - 50;
    const projs = [];
    const bullets = [];
    let bx = W / 2,
      by = 90,
      bt = 0;
    let lastBullet = 0;
    const bulletCooldown = 300;

    const bgEl = makeDiv('', {
      position: 'absolute', inset: '0',
      background: 'radial-gradient(ellipse at 50% 30%, rgba(255,60,172,0.1) 0%, transparent 70%)',
      pointerEvents: 'none',
    });
    gameArea.appendChild(bgEl);

    const bossEl = document.createElement('div');
    bossEl.style.cssText = `
      position:absolute;
      width:120px; height:90px;
      background:none; box-shadow:none; border:none;
      border-radius:0; outline:none; padding:0; margin:0;
      pointer-events:none;
    `;
    const bossImg = makeImg(
      'img/boss.png',
      'width:120px;height:90px;image-rendering:pixelated;display:block;pointer-events:none;filter:drop-shadow(0 0 16px rgba(255,60,172,0.8));'
    );
    bossEl.appendChild(bossImg);
    gameArea.appendChild(bossEl);

    const hpTrack = document.createElement('div');
    hpTrack.style.cssText =
      'position:absolute;width:120px;height:8px;background:rgba(255,255,255,0.1);border-radius:100px;';
    const hpFill = document.createElement('div');
    hpFill.style.cssText = 'height:100%;width:100%;background:#ff3cac;border-radius:100px;transition:width 0.2s;';
    hpTrack.appendChild(hpFill);
    gameArea.appendChild(hpTrack);

    const playerEl = document.createElement('div');
    playerEl.style.cssText = `
      position:absolute;
      width:${pSize}px; height:${pSize}px;
      background:none; box-shadow:none; border:none;
      border-radius:0; outline:none; padding:0;
    `;
    const playerImg = makeImg(
      'img/vaisseau.png',
      `width:${pSize}px;height:${pSize}px;image-rendering:pixelated;display:block;pointer-events:none;filter:drop-shadow(0 0 10px rgba(0,245,212,0.7));`
    );
    playerEl.appendChild(playerImg);
    gameArea.appendChild(playerEl);

    const hint = makeDiv('', {
      position: 'absolute', bottom: '12px', left: '50%', transform: 'translateX(-50%)', fontFamily: FONT,
      fontSize: '13px', color: 'rgba(255,255,255,0.4)', pointerEvents: 'none', whiteSpace: 'nowrap',
    });
    hint.textContent = 'Q/D pour bouger • ESPACE pour tirer';
    uiLayer.appendChild(hint);

    const hpLabel = makeDiv('', {
      position: 'absolute', top: '10px', left: '50%', transform: 'translateX(-50%)', fontFamily: FONT,
      fontSize: '14px', color: 'rgba(255,255,255,0.6)', pointerEvents: 'none',
    });
    hpLabel.textContent = `❤️ ${HP}/${HP}`;
    uiLayer.appendChild(hpLabel);

    const shootInterval = 800 / state.speed;
    let lastShot = 0;

    function shoot(ts) {
      if (done || !state.active) return;
      if (ts - lastBullet < bulletCooldown) return;
      lastBullet = ts;

      const b = makeImg(
        'img/bullet_violet.png',
        `position:absolute;width:16px;height:16px;image-rendering:pixelated;pointer-events:none;left:${px(ppx - 8)};top:${px(ppy - pSize / 2)};`
      );
      gameArea.appendChild(b);
      bullets.push({ el: b, x: ppx, y: ppy - pSize / 2 });
    }

    let lastTs;
    function loop(ts) {
      if (!state.active || done) return;
      bt = ts / 1000;
      const dt = frameDt(ts, lastTs);
      lastTs = ts;

      if (keys['ArrowLeft'] || keys['KeyA']) ppx = Math.max(pSize / 2, ppx - 280 * dt);
      if (keys['ArrowRight'] || keys['KeyD']) ppx = Math.min(W - pSize / 2, ppx + 280 * dt);
      if (keys['Space']) shoot(ts);

      playerEl.style.left = px(ppx - pSize / 2);
      playerEl.style.top = px(ppy - pSize / 2);

      bx = W / 2 + Math.sin(bt * 1.4) * 180;
      by = 70 + Math.sin(bt * 2.5) * 20;
      bossEl.style.left = px(bx - 60);
      bossEl.style.top = px(by - 45);
      hpTrack.style.left = px(bx - 60);
      hpTrack.style.top = px(by + 50);

      const bulletSpeed = 400;
      for (let i = bullets.length - 1; i >= 0; i--) {
        const b = bullets[i];
        b.y -= bulletSpeed * dt;
        b.el.style.top = px(b.y);

        if (b.y < -20) {
          b.el.remove();
          bullets.splice(i, 1);
          continue;
        }

        if (b.x > bx - 60 && b.x < bx + 60 && b.y > by - 45 && b.y < by + 45) {
          b.el.remove();
          bullets.splice(i, 1);
          hits++;
          hpFill.style.width = ((HP - hits) / HP) * 100 + '%';
          hpLabel.textContent = `❤️ ${HP - hits}/${HP}`;
          bossImg.style.filter = 'brightness(3) drop-shadow(0 0 16px rgba(255,60,172,0.8))';
          later(() => {
            if (bossImg) bossImg.style.filter = 'drop-shadow(0 0 16px rgba(255,60,172,0.8))';
          }, 100);
          if (hits >= HP) {
            done = true;
            endMiniGame(true);
            return;
          }
          continue;
        }
      }

      if (ts - lastShot > shootInterval) {
        lastShot = ts;
        const n = Math.min(1 + Math.floor(state.speed), 3);
        for (let i = 0; i < n; i++) {
          const ox = (i - (n - 1) / 2) * 40 + Math.random() * 20 - 10;
          const proj = makeImg(
            'img/bullet.png',
            `position:absolute;width:24px;height:24px;image-rendering:pixelated;pointer-events:none;left:${px(bx + ox - 12)};top:${px(by + 46)};`
          );
          gameArea.appendChild(proj);
          projs.push({ el: proj, x: bx + ox, y: by + 46 });
        }
      }

      const projSpeed = 280 * state.speed;
      for (let i = projs.length - 1; i >= 0; i--) {
        const p = projs[i];
        p.y += projSpeed * dt;
        p.el.style.top = px(p.y);
        if (p.y > GAME_H) {
          p.el.remove();
          projs.splice(i, 1);
          continue;
        }
        if (Math.hypot(p.x - ppx, p.y - ppy) < (12 + pSize / 2) * 0.85) {
          done = true;
          endMiniGame(false);
          return;
        }
      }

      nextFrame(loop);
    }
    nextFrame(loop);
  },
};

// ===== TÉLÉPHONE =====
// Les mini-jeux sont codés pour la souris et le clavier : ici on transforme les gestes
// en événements souris / clavier. Chaque mini-jeu choisit son type avec "touch" :
//   rien     toucher ou glisser directement les éléments
//   space    toucher l'écran = barre espace        hold    maintenir = espace enfoncé
//   move     glisser = bouger la souris            scroll  balayer = molette
//   dpad     croix directionnelle                  keys    clavier de lettres
//   jump / fire   flèches + bouton d'action

const coarsePointer = matchMedia('(hover: none) and (pointer: coarse)');

let touchMode = coarsePointer.matches;
let touchGame = null; // mini-jeu en cours
// souris virtuelle pour les jeux où on glisse le doigt
let cursor = { x: W / 2, y: GAME_H / 2 };

const TOUCH_LABELS = {
  space: "touche l'écran",
  hold: 'maintiens le doigt',
  move: 'glisse le doigt',
  scroll: 'balaye vers le haut',
  dpad: "flèches à l'écran",
  jump: 'flèches + saut',
  fire: 'flèches + tir',
  keys: "clavier à l'écran",
};
function touchLabel(game) {
  return TOUCH_LABELS[game.touch] || 'doigt';
}

// Adapte l'affichage à la taille de l'écran (sur un PC normal, rien ne change)
function fitScreen() {
  const root = document.documentElement;
  const compact = touchMode || innerWidth < 620 || innerHeight < 540;
  root.classList.toggle('touch', touchMode);
  root.classList.toggle('compact', compact);
  if (!compact) {
    root.classList.remove('wide');
    stageEl.style.transform = '';
    stageScale = 1;
    return;
  }
  const w = wrapperEl.clientWidth,
    h = wrapperEl.clientHeight;
  const wide = w > h * 1.1;
  root.classList.toggle('wide', wide);

  const TOP = 52,
    VISIBLE_H = H - TOP;
  let y;
  if (wide) {
    stageScale = Math.min(h / VISIBLE_H, (w - 2 * Math.min(146, w * 0.22)) / W);
    y = (h - VISIBLE_H * stageScale) / 2;
    const side = (w - W * stageScale) / 2;
    controlsEl.style.setProperty('--side', side + 'px');
    controlsEl.style.setProperty('--pad', Math.min(64, (side - 20) / 3) + 'px');
  } else {
    const HUD = 56,
      free = h - HUD;
    stageScale = Math.min(w / W, (free - 164) / VISIBLE_H);
    const stageH = VISIBLE_H * stageScale;
    const ctl = Math.min(280, free - stageH);
    y = HUD + (free - stageH - ctl) / 2;
    controlsEl.style.setProperty('--ctl', ctl + 'px');
    controlsEl.style.setProperty('--pad', Math.min(68, (ctl - 20) / 3) + 'px');
  }
  const x = (w - W * stageScale) / 2;
  stageEl.style.transform = `translate(${x}px, ${y - TOP * stageScale}px) scale(${stageScale})`;
}

function setTouchMode(enabled) {
  if (touchMode === enabled) return;
  touchMode = enabled;
  applyTouchTexts();
  fitScreen();
}

function applyTouchTexts() {
  document.getElementById('insert-coin').innerHTML = touchMode
    ? 'tap the screen <br>to insert coins'
    : 'press enter <br>to insert coins';
  document.getElementById('title-controls').textContent = touchMode
    ? "Contrôles : touche, glisse et boutons à l'écran"
    : 'Contrôles possibles : Clic souris • Clavier WASD / Flèches • Espace';
}

function setTouchGame(game) {
  releaseAllKeys();
  touchGame = game;
  cursor = { x: W / 2, y: GAME_H / 2 };
  wrapperEl.dataset.touch = touchMode && game ? game.touch || 'tap' : '';
  if (game) {
    document.getElementById('tc-hint').textContent = game.touchTip || '';
    document.getElementById('tc-action').textContent = game.touch === 'jump' ? 'SAUT' : 'TIR';
  }
}

// Consignes tactiles, et texte agrandi car la zone de jeu est réduite
function adaptHints(game) {
  if (!document.documentElement.classList.contains('compact')) return;
  [...uiLayer.children].forEach(el => {
    const s = el.style;
    if (s.pointerEvents !== 'none' || !s.fontSize || parseInt(s.fontSize) > 14) return;
    const isHint = parseInt(s.bottom) <= 24 || /souris|espace|wasd/i.test(el.textContent);
    if (touchMode && isHint && game.touchTip) {
      el.textContent = game.touchTip;
      el.classList.add('stage-hint');
    }
    s.whiteSpace = 'nowrap';
    let size = 20;
    do {
      s.fontSize = size + 'px';
    } while (el.scrollWidth > W - 20 && --size > 11);
  });
}

// Touches tenues par chaque doigt
const heldKeys = new Map();

function sendKey(type, code, key, repeat = false) {
  document.dispatchEvent(new KeyboardEvent(type, { code, key, repeat, bubbles: true }));
}
function holdKey(id, code, key, el) {
  releaseKey(id);
  if (el) el.classList.add('pressed');
  // répétition comme sur un vrai clavier
  const timer = setInterval(() => sendKey('keydown', code, key, true), 140);
  heldKeys.set(id, { code, key, el, timer });
  sendKey('keydown', code, key);
}
function releaseKey(id) {
  const k = heldKeys.get(id);
  if (!k) return;
  heldKeys.delete(id);
  clearInterval(k.timer);
  if (k.el) k.el.classList.remove('pressed');
  sendKey('keyup', k.code, k.key);
}
function releaseAllKeys() {
  [...heldKeys.keys()].forEach(releaseKey);
}
function tapKey(code, key) {
  sendKey('keydown', code, key);
  sendKey('keyup', code, key);
}

document.getElementById('tc-keys').innerHTML = ['AZERTYUIOP', 'QSDFGHJKLM', 'WXCVBN']
  .map(
    row =>
      '<div>' +
      [...row].map(c => `<div class="tc-btn" data-code="Key${c}" data-key="${c}">${c}</div>`).join('') +
      '</div>'
  )
  .join('');

function sendMouse(type, target, x, y) {
  target.dispatchEvent(
    new MouseEvent(type, { bubbles: true, cancelable: true, view: window, clientX: x, clientY: y, button: 0 })
  );
}

// Si le doigt tombe juste à côté d'un élément cliquable, on prend quand même cet élément
function pickTarget(x, y) {
  const clickable = el => el && stageEl.contains(el) && /pointer|grab/.test(getComputedStyle(el).cursor);
  const direct = document.elementFromPoint(x, y);
  if (clickable(direct)) return direct;
  for (const r of [8, 15, 22]) {
    for (let a = 0; a < 8; a++) {
      const el = document.elementFromPoint(x + r * Math.cos((a * Math.PI) / 4), y + r * Math.sin((a * Math.PI) / 4));
      if (clickable(el) && !el.closest('[data-bad="1"]')) return el;
    }
  }
  return direct || wrapperEl;
}

function moveCursor(dx, dy) {
  const GAIN = 1.3;
  cursor.x = Math.max(0, Math.min(W, cursor.x + (dx / stageScale) * GAIN));
  cursor.y = Math.max(0, Math.min(GAME_H, cursor.y + (dy / stageScale) * GAIN));
  const r = gameArea.getBoundingClientRect();
  sendMouse('mousemove', gameArea, r.left + cursor.x * stageScale, r.top + cursor.y * stageScale);
}

// Quand le téléphone rame, le navigateur envoie parfois un vrai clic en plus du nôtre :
// on l'ignore, sinon chaque appui compte double
let lastGameTouch = -Infinity;

['mousedown', 'mouseup', 'mousemove', 'click'].forEach(type =>
  addEventListener(
    type,
    e => {
      if (e.isTrusted && performance.now() - lastGameTouch < 700) {
        e.stopImmediatePropagation();
        e.preventDefault();
      }
    },
    true
  )
);

function onTouchStart(e) {
  setTouchMode(true);
  const el = e.target;
  // les menus gardent le comportement normal du navigateur
  if (el.closest('.screen, #hud, #manual-back-btn, #lobby-leaderboard-overlay')) {
    lastGameTouch = -Infinity;
    return;
  }
  if (e.cancelable) e.preventDefault();
  lastGameTouch = performance.now();

  for (const t of e.changedTouches) trackTouch(t, el);
}

function trackTouch(t, el) {
  const id = t.identifier;
  let lastX = t.clientX,
    lastY = t.clientY;
  let fromX = lastX,
    fromY = lastY;
  let target = null;
  const mode = () => (state.active && touchGame ? touchGame.touch || 'tap' : 'tap');

  const button = el.closest('.tc-btn');
  if (button) {
    holdKey(id, button.dataset.code, button.dataset.key, button);
  } else if (mode() === 'space') {
    tapKey('Space', ' ');
  } else if (mode() === 'hold' || mode() === 'fire') {
    holdKey(id, 'Space', ' ');
  } else if (mode() === 'tap' || mode() === 'jump') {
    target = pickTarget(lastX, lastY);
    sendMouse('mousemove', target, lastX, lastY);
    sendMouse('mousedown', target, lastX, lastY);
    sendMouse('click', target, lastX, lastY);
  }

  function onMove(e) {
    const p = [...e.changedTouches].find(c => c.identifier === id);
    if (!p) return;
    if (e.cancelable) e.preventDefault();
    const dx = p.clientX - lastX,
      dy = p.clientY - lastY;
    lastX = p.clientX;
    lastY = p.clientY;

    if (button) {
      // passer d'une flèche à l'autre sans lever le doigt
      const under = document.elementFromPoint(lastX, lastY);
      const next = under && under.closest('#tc-dpad .tc-btn, #tc-lr .tc-btn');
      const held = heldKeys.get(id);
      if (next && held && held.el !== next && next.parentNode === button.parentNode) {
        holdKey(id, next.dataset.code, next.dataset.key, next);
      }
    } else if (mode() === 'move') {
      moveCursor(dx, dy);
    } else if (mode() === 'scroll') {
      wrapperEl.dispatchEvent(new WheelEvent('wheel', { deltaY: (dy / stageScale) * 2, cancelable: true }));
    } else if (mode() === 'dpad' && touchGame.swipe) {
      const sx = lastX - fromX,
        sy = lastY - fromY;
      if (Math.max(Math.abs(sx), Math.abs(sy)) > 26) {
        const code =
          Math.abs(sx) > Math.abs(sy) ? (sx > 0 ? 'ArrowRight' : 'ArrowLeft') : sy > 0 ? 'ArrowDown' : 'ArrowUp';
        tapKey(code, code);
        fromX = lastX;
        fromY = lastY;
      }
    } else if (target) {
      sendMouse('mousemove', target, lastX, lastY);
    }
  }
  function onEnd(e) {
    if (![...e.changedTouches].some(c => c.identifier === id)) return;
    el.removeEventListener('touchmove', onMove);
    el.removeEventListener('touchend', onEnd);
    el.removeEventListener('touchcancel', onEnd);
    lastGameTouch = performance.now();
    releaseKey(id);
    if (target) sendMouse('mouseup', target.isConnected ? target : document, lastX, lastY);
  }
  // sur l'élément lui-même : s'il est supprimé, il est le seul à recevoir la fin du geste
  el.addEventListener('touchmove', onMove, { passive: false });
  el.addEventListener('touchend', onEnd);
  el.addEventListener('touchcancel', onEnd);
}

wrapperEl.addEventListener('touchstart', onTouchStart, { passive: false });
document.addEventListener('gesturestart', e => e.preventDefault());
document.addEventListener('contextmenu', e => {
  if (touchMode) e.preventDefault();
});
// PC avec écran tactile : on repasse en mode souris dès qu'elle est utilisée
document.addEventListener('pointerdown', e => {
  if (e.pointerType === 'mouse' && !coarsePointer.matches) setTouchMode(false);
});

applyTouchTexts();
fitScreen();
addEventListener('resize', fitScreen);
new ResizeObserver(fitScreen).observe(wrapperEl);

// ===== PRÉCHARGEMENT =====
// Sans ça, en 4G, les images arrivent après la fin du mini-jeu

const IMAGES = `
  0_yellow 1_yellow 2_yellow 3_yellow 4_yellow 5_yellow 6_yellow 7_yellow 8_yellow 9_yellow
  aimant ampoule_allumee ampoule_eteinte arcade arcavecfleche arcsansfleche balance balle
  ballon_bleu ballon_helium ballon_rouge ballon_vert bateau bombe boss bouledefeu
  bouton_pas_presse bouton_presse brique brique_bleu brique_rouge bullet bullet_bleu bullet_cyan
  bullet_jaune bullet_orange bullet_pink bullet_rouge bullet_vert bullet_violet capitaine carotte
  carre carre_cyan cercle cheval chockbar cible cible_mouvante clement diamant eclair_timingbarre
  eponge escargot ethan fantome feu_jaune feu_rouge feu_vert fire.gif fleche flechedirectionnelle
  fromage fusee gobelet gyroscope happy heart heart_orange heartfull heartnotfull heure_0h
  heure_0h15 heure_3h heure_3h45 heure_3h52 heure_6h15 heure_6h30 hihihi key lapin loose losange
  loupe_chaude loupe_froide maxime medaille_1 medaille_2 medaille_3 mer moins nuage oignon panier
  pentagone piano_a piano_e piano_r piano_z pic pierre pingouin plateforme plus police_stop pomme
  pomme_verte pts_yellow receptacle_cyan receptacle_pink renard rond_1 rond_2 rond_3 rond_4
  rond_5 rond_6 rond_7 satya snake_corps snake_head sort_eau sort_feu sort_spirale soundoff
  soundon souris star tache tetedemort thermo_plein thermo_vide tortue trophee trou trou_taupe
  vaisseau voleur win
`
  .trim()
  .split(/\s+/);

const preloaded = [];
addEventListener('load', () => {
  IMAGES.forEach(name => {
    const img = new Image();
    img.src = 'img/' + (name.includes('.') ? name : name + '.png');
    preloaded.push(img);
  });
});
