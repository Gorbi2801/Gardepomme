// ══════════════════════════════════════════════════════════════════════
//  LE LAPIN DES BRUMES
//  · Contrats & commandes, Inventaire : mêmes écrans que la Boutique d'Alchimie (boutique.js), avec sa propre fiche
//  · Planning : services, soirées, réservations… semaine par semaine, avec les commandes à livrer
//  Tables : gp_lapin_stock, gp_lapin_contrats, gp_lapin_achats, gp_lapin_commandes, gp_lapin_planning
// ══════════════════════════════════════════════════════════════════════
const LapinDesBrumes = creerBoutique({
  id: 'lapin',
  objet: 'LapinDesBrumes',
  nom: 'Le Lapin des Brumes',
  sections: { commandes: 'lapin_commandes', stock: 'lapin_stock' },
  fichier: 'lapin_des_brumes',   // nom des exports CSV
  produits: { 'Plat': 'Plats', 'Boisson': 'Boissons' },
  unites: ['unité', 'portion', 'bol', 'chope', 'verre', 'bouteille', 'tonneau', 'lot'],
  textes: {
    introCommandes: 'Commandes des clients et contrats avec les fournisseurs du Lapin des Brumes. Le commerce tient sa propre caisse, séparée du Trésor de la baronnie.',
    introStock: 'Ingrédients, plats, boissons et prix du Lapin des Brumes. Les livraisons, les réceptions et les préparations mettent le stock à jour tout seuls.',
    caisse: 'Caisse du Lapin',
    chercherCommande: 'Chercher un client, un plat…',
    exClient: 'Ysolde Verchamps',
    exFournisseur: 'Ferme des Hautes-Herbes',
    produitsEnStock: 'Plats & boissons en stock',
    stockVide: 'Aucun article. Ajoute tes ingrédients, tes plats et tes boissons.',
    effets: 'Description',
    recettesVide: "Ajoute d'abord des plats ou des boissons dans l'inventaire (type Plat ou Boisson).",
    chercherProduit: 'Chercher un plat, une boisson',
    aucunProduit: 'Aucun plat sélectionné.',
    titreDiscord: 'Le Lapin des Brumes',
  },
});

// ══════════════════════════════════════════════════════════════════════
//  SECTION « PLANNING »
// ══════════════════════════════════════════════════════════════════════
const PL_TYPES = ['Service', 'Soirée', 'Réservation', 'Livraison', 'Autre'];
const PL_JOURS = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'];
let plLundi = null;    // lundi de la semaine affichée (AAAA-MM-JJ)
let plFiltre = '';     // type affiché ('' = tous)

// Noms des champs dans l'historique
Object.assign(FIELD_LABEL, { type: 'Type', date_jour: 'Jour', heure_debut: 'Début', heure_fin: 'Fin', personnes: 'Personnes' });

// ── Outils ──────────────────────────────────────────────────────────
const plIso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
function plPlus(iso, jours) { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + jours); return plIso(d); }
function plLundiDe(iso) { const d = new Date(iso + 'T12:00:00'); return plPlus(iso, -((d.getDay() + 6) % 7)); }
const plType = e => (PL_TYPES.includes(e?.type) ? e.type : 'Autre');
const plCourt = h => String(h || '').slice(0, 5);          // la base renvoie « 18:00:00 »
const plHeure = h => { const [a, b] = plCourt(h).split(':'); return `${Number(a)}h${b === '00' ? '' : b}`; };   // « 18h », « 18h30 »
function plHoraire(e) {
  if (!e.heure_debut) return '';
  return e.heure_fin ? `${plHeure(e.heure_debut)} – ${plHeure(e.heure_fin)}` : plHeure(e.heure_debut);
}
// Sans heure d'abord (toute la journée), puis par heure de début
const plTri = (a, b) => plCourt(a.heure_debut).localeCompare(plCourt(b.heure_debut)) || String(a.titre || '').localeCompare(String(b.titre || ''), 'fr');

RENDERERS.lapin_planning = () => {
  const head = sectionHead('Planning', 'Les services, les soirées et les réservations du Lapin des Brumes, semaine par semaine. Les commandes à livrer s\'y inscrivent toutes seules, au jour prévu.');
  const d = DB.boutiques.lapin;
  if (!d.planningOk) {
    return `${head}<div class="callout"><p><strong>Le planning n'a pas pu être chargé.</strong></p>
      <p>${isLogged() ? 'Recharge la page. Si le message revient, vérifie dans Supabase que la table <code>gp_lapin_planning</code> existe.' : 'Réessaie dans un moment.'}</p></div>`;
  }
  if (!plLundi) plLundi = plLundiDe(today());
  const edit = canEdit('lapin_planning');
  const jours = PL_JOURS.map((nom, i) => ({ nom, date: plPlus(plLundi, i) }));
  const dimanche = jours[6].date;
  const semaine = d.planning.filter(e => e.date_jour >= plLundi && e.date_jour <= dimanche);
  const aLivrer = d.commandes.filter(c => c.statut === AL_EN_COURS && c.date_livraison >= plLundi && c.date_livraison <= dimanche);
  const retard = aLivrer.filter(c => c.date_livraison < today()).length;
  const nb = t => semaine.filter(e => plType(e) === t).length;
  const cetteSemaine = plLundi === plLundiDe(today());

  return `${head}
  <div class="summary-strip">
    <div><span>Services</span><strong>${nb('Service')}</strong></div>
    <div><span>Soirées</span><strong>${nb('Soirée')}</strong></div>
    <div><span>Réservations</span><strong>${nb('Réservation')}</strong></div>
    <div${retard ? ' class="alert"' : ''}><span>Commandes à livrer</span><strong>${aLivrer.length}${retard ? ` <small>dont ${retard} en retard</small>` : ''}</strong></div>
  </div>
  <div class="sheet">
    <div class="toolbar">
      <button class="btn btn-ghost" onclick="plAller(-1)" aria-label="Semaine précédente">‹ Précédente</button>
      <button class="btn btn-ghost" onclick="plAller(0)"${cetteSemaine ? ' aria-current="date"' : ''}>Cette semaine</button>
      <button class="btn btn-ghost" onclick="plAller(1)" aria-label="Semaine suivante">Suivante ›</button>
      <select id="pl-type" onchange="plFiltrer(this.value)" aria-label="Type">
        <option value="">Tout afficher</option>${PL_TYPES.map(t => `<option${t === plFiltre ? ' selected' : ''}>${t}</option>`).join('')}
      </select>
      ${edit ? '<div class="toolbar-actions"><button class="btn btn-primary" onclick="plEditer()">Ajouter au planning</button></div>' : ''}
    </div>
    <h3 class="sheet-title">Semaine du ${fmtDate(plLundi)} au ${fmtDate(dimanche)}</h3>
    <div class="pl-semaine">${jours.map(j => plJour(j, semaine, aLivrer, edit)).join('')}</div>
  </div>
  ${sectionHistory(['gp_lapin_planning'])}`;
};

function plJour(j, semaine, aLivrer, edit) {
  const inscrits = semaine.filter(e => e.date_jour === j.date && (!plFiltre || plType(e) === plFiltre)).sort(plTri);
  const cmds = !plFiltre || plFiltre === 'Livraison' ? aLivrer.filter(c => c.date_livraison === j.date) : [];
  const auj = j.date === today();
  const lignes = cmds.map(plLigneCommande).join('') + inscrits.map(e => plLigne(e, edit)).join('');
  return `<section class="pl-jour${auj ? ' auj' : ''}">
    <h4><span>${j.nom}</span><small>${new Date(j.date + 'T12:00:00').toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' })}${auj ? ' · aujourd\'hui' : ''}</small></h4>
    ${lignes ? `<ul>${lignes}</ul>` : '<p class="muted-text pl-vide">Rien de prévu</p>'}
    ${edit ? `<button class="icon-btn pl-plus" title="Ajouter ce jour-là" aria-label="Ajouter au planning du ${j.nom.toLowerCase()}" onclick="plEditer(null,'${j.date}')">+</button>` : ''}
  </section>`;
}

function plLigne(e, edit) {
  const t = plType(e);
  return `<li class="pl-creneau pl-${norm(t)}">
    <span class="pl-heure">${esc(plHoraire(e))}</span>
    <div class="pl-quoi"><strong>${esc(e.titre)}</strong> <span class="pl-genre">${t}</span>
      ${e.personnes ? `<p>${esc(e.personnes)}</p>` : ''}${e.notes ? `<p class="pl-notes">${esc(e.notes)}</p>` : ''}</div>
    ${edit ? `<div class="pl-actions">
      <button class="icon-btn" title="Copier à la semaine suivante" aria-label="Copier ${esc(e.titre)} à la semaine suivante" onclick="plCopier('${e.id}')"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M9 9h11v11H9zM5 15H4V4h11v1"/></svg></button>
      <button class="icon-btn" title="Modifier" aria-label="Modifier" onclick="plEditer('${e.id}')">✎</button>
      <button class="icon-btn danger" title="Supprimer" aria-label="Supprimer" onclick="plSupprimer('${e.id}')">✕</button>
    </div>` : ''}
  </li>`;
}

// Commande à livrer : vient de « Contrats & commandes », rien à saisir ici
function plLigneCommande(c) {
  const retard = c.date_livraison < today();
  const articles = (Array.isArray(c.lignes) ? c.lignes : []).map(l => `${num(l.quantite).toLocaleString('fr-FR')} ${l.nom || '?'}`).join(', ');
  return `<li class="pl-creneau pl-commande">
    <span class="pl-heure"></span>
    <div class="pl-quoi"><button class="link" onclick="go('lapin_commandes');LapinDesBrumes.alOuvrirCommande('${c.id}')">Commande de ${esc(c.client)}</button>
      <span class="pl-genre${retard ? ' al-bas' : ''}">${retard ? 'En retard' : 'À livrer'}</span>${articles ? `<p>${esc(articles)}</p>` : ''}</div>
  </li>`;
}

function plAller(sens) { plLundi = sens ? plPlus(plLundi, 7 * sens) : plLundiDe(today()); renderActive(); }
function plFiltrer(t) { plFiltre = t; renderActive(); }

// ── Ajouter, modifier, copier, supprimer ────────────────────────────
function plChamps(valeurs = {}) {
  return [
    { key: 'titre', label: 'Intitulé', required: true, full: true, hint: 'Ex : Service du soir, Soirée contes, Table pour 6.' },
    { key: 'type', label: 'Type', type: 'select', options: PL_TYPES },
    { key: 'date_jour', label: 'Jour', type: 'date', required: true },
    { key: 'heure_debut', label: 'Début', type: 'time' },
    { key: 'heure_fin', label: 'Fin', type: 'time', hint: 'Une fin après minuit est possible (ex : 20:00 à 02:00).' },
    { key: 'personnes', label: 'Personnes', full: true, hint: 'Employés de service, artiste, client qui réserve…' },
    { key: 'notes', label: 'Notes', type: 'textarea', rows: 2 },
  ].map(f => (f.key in valeurs ? { ...f, default: valeurs[f.key] } : f));
}
function plFormulaire(row, valeurs) {
  let jour = null;
  openEditor({
    table: 'gp_lapin_planning', section: 'lapin_planning', title: row ? row.titre : 'planning', row, fields: plChamps(valeurs),
    transform: d => {
      if (d.heure_fin && !d.heure_debut) throw new Error("Indique aussi l'heure de début.");
      jour = d.date_jour;
      return d;
    },
    after: async () => { if (jour) plLundi = plLundiDe(jour); await reload(); },   // la semaine du jour choisi s'affiche
  });
}
const plCreneau = id => DB.boutiques.lapin.planning.find(e => e.id === id);
function plEditer(id, jour) {
  const e = id ? plCreneau(id) : null;
  if (id && !e) return;
  const aujourdhui = today();
  const defaut = plLundi && plLundi !== plLundiDe(aujourdhui) ? plLundi : aujourdhui;
  plFormulaire(e ? { ...e, type: plType(e), heure_debut: plCourt(e.heure_debut), heure_fin: plCourt(e.heure_fin) } : null,
    e ? {} : { date_jour: jour || defaut, type: plFiltre || 'Service' });
}
function plCopier(id) {
  const e = plCreneau(id);
  if (!e) return;
  plFormulaire(null, { titre: e.titre, type: plType(e), date_jour: plPlus(e.date_jour, 7), heure_debut: plCourt(e.heure_debut),
    heure_fin: plCourt(e.heure_fin), personnes: e.personnes || '', notes: e.notes || '' });
}
function plSupprimer(id) {
  const e = plCreneau(id);
  if (!e) return;
  removeRow({ table: 'gp_lapin_planning', section: 'lapin_planning', id, label: `${e.titre} (${fmtDate(e.date_jour)})`, after: reload });
}
