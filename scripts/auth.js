// ══════════════════════════════════════════════════════════════════════
//  MODES DE MODIFICATION — mots de passe partagés, pas de comptes Supabase
//  · Intendance : modifie tout le livret (mot de passe : secret GitHub INTENDANCEPASSWORD)
//  · Alchimie   : modifie uniquement la Boutique d'Alchimie (secret GitHub ALCHIMIEPASSWORD)
//  · Lapin      : modifie uniquement Le Lapin des Brumes (secret GitHub LAPINPASSWORD)
//  Les mots de passe sont écrits dans config.js par GitHub Actions, jamais dans le repo.
// ══════════════════════════════════════════════════════════════════════
const MODES = {
  intendance: {
    titre: 'Mode intendance', bouton: 'Intendance', actif: 'Mode intendance actif',
    texte: 'Ce mode permet de modifier le livret. Réservé au baron et aux intendants.',
    ok: 'Accéder au mode intendance', cle: 'intendancePassword', secret: 'INTENDANCEPASSWORD',
  },
  alchimie: {
    titre: 'Mode alchimie', bouton: 'Alchimie', actif: 'Mode alchimie actif',
    texte: "Ce mode permet de modifier uniquement la Boutique d'Alchimie (contrats, commandes, stock). Le reste du livret reste en lecture.",
    ok: 'Accéder au mode alchimie', cle: 'alchimiePassword', secret: 'ALCHIMIEPASSWORD',
  },
  lapin: {
    titre: 'Mode Lapin des Brumes', bouton: 'Lapin', actif: 'Mode Lapin des Brumes actif',
    texte: 'Ce mode permet de modifier uniquement Le Lapin des Brumes (contrats, commandes, inventaire, planning). Le reste du livret reste en lecture.',
    ok: 'Accéder au mode Lapin', cle: 'lapinPassword', secret: 'LAPINPASSWORD',
  },
};

function openIntendance() { openConnexion('intendance'); }
function openAlchimie() { openConnexion('alchimie'); }
function openLapin() { openConnexion('lapin'); }

function openConnexion(mode) {
  const m = MODES[mode];
  if (!m) return;
  openModal({
    title: m.titre,
    body: `<p class="modal-text">${esc(m.texte)}</p>
      <div class="form-grid">
        <div class="field full">
          <label for="int-name">Votre nom (pour l'historique)</label>
          <input id="int-name" placeholder="Prénom + Nom" autocomplete="name">
        </div>
        <div class="field full">
          <label for="int-pass">Mot de passe</label>
          <input id="int-pass" type="password" autocomplete="current-password">
        </div>
      </div>`,
    okLabel: m.ok,
    onOk: async () => {
      const name = document.getElementById('int-name').value.trim();
      const pass = document.getElementById('int-pass').value;
      if (!name) return modalError('Entrez votre nom.');
      if (!CFG[m.cle]) return modalError(`Mot de passe non configuré (secret GitHub ${m.secret} manquant).`);
      if (pass !== CFG[m.cle]) return modalError('Mot de passe incorrect.');
      _editMode = true;
      _mode = mode;
      _intendantName = name;
      try {
        sessionStorage.setItem('gp_intendant', JSON.stringify({ name, ts: Date.now(), mode }));
      } catch (_) {}
      toast(`${m.titre} activé. Bienvenue, ${name}.`);
      renderSessionUI();
      await refreshAll();
      // Dans le mode d'une boutique, on ouvre directement cette boutique
      const secs = MODE_SECTIONS[mode];
      if (secs && !secs.includes(activeSection)) go(secs[0]);
    },
  });
}

function quitIntendance() {
  _editMode = false;
  _mode = '';
  _intendantName = '';
  try { sessionStorage.removeItem('gp_intendant'); } catch (_) {}
  renderSessionUI();
  refreshAll();
}

function loadSession() {
  try {
    const stored = sessionStorage.getItem('gp_intendant');
    if (stored) {
      const { name, ts, mode } = JSON.parse(stored);
      if (name && Date.now() - ts < 8 * 3600 * 1000) {
        _editMode = true;
        _mode = MODE_SECTIONS[mode] ? mode : 'intendance';   // anciennes sessions : intendance
        _intendantName = name;
      } else {
        sessionStorage.removeItem('gp_intendant');
      }
    }
  } catch (_) {}
  renderSessionUI();
}

function renderSessionUI() {
  const box = document.getElementById('session-box');
  document.body.classList.toggle('is-logged', _editMode);
  if (!_editMode) {
    box.innerHTML = `<p class="session-mode">Consultation libre</p>
    <div class="session-btns">
      <button class="btn btn-ghost large" onclick="openIntendance()">${MODES.intendance.bouton}</button>
      <button class="btn btn-ghost" onclick="openAlchimie()">${MODES.alchimie.bouton}</button>
      <button class="btn btn-ghost" onclick="openLapin()">${MODES.lapin.bouton}</button>
    </div>`;
  } else {
    box.innerHTML = `<div class="session-who">
        <strong>${esc(_intendantName)}</strong>
        <em>${(MODES[_mode] || MODES.intendance).actif}</em>
      </div>
      <button class="btn btn-ghost" onclick="quitIntendance()">Quitter</button>`;
  }
  renderNav();
}
