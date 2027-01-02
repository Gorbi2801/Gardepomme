// ══════════════════════════════════════════════════════════════════════
//  MOTEUR COMMUN DES BOUTIQUES (Boutique d'Alchimie, Le Lapin des Brumes)
//  · Contrats & commandes : commandes des clients, contrats avec les fournisseurs, caisse de la boutique
//  · Inventaire           : articles en stock, recettes (bouton « Préparer »), liste des prix
//  Chaque boutique a sa propre caisse : rien n'est inscrit au Trésor de la baronnie.
//  Le stock bouge tout seul : livraison d'une commande (−), réception d'un fournisseur (+), préparation (− ingrédients, + produits).
//
//  creerBoutique({...}) installe une boutique à partir de sa fiche (voir alchimie.js et lapin.js).
//  Chaque boutique garde ses données, ses tables et ses écrans ouverts pour elle : rien ne se mélange entre deux boutiques.
//  (Le préfixe « al » des fonctions et des styles vient de la Boutique d'Alchimie, la première du livret.)
// ══════════════════════════════════════════════════════════════════════
const AL_EN_COURS = 'En préparation', AL_LIVREE = 'Livrée', AL_ANNULEE = 'Annulée';
const AL_CTR_STATUTS = ['Actif', 'Suspendu', 'Terminé'];
const AL_FREQUENCES = ['Chaque semaine', 'Toutes les deux semaines', 'Chaque mois', 'À la demande'];

function creerBoutique(B) {
const NS = B.objet;                       // nom de l'objet global, repris dans les boutons (onclick)
const D = DB.boutiques[B.id];             // données : stock, contrats, achats, commandes, ok
const S = B.sections;                     // clés des sections : commandes, stock
const T = tablesBoutique(B.id);           // tables de la base
const X = B.textes;
const AL_PRODUITS = Object.keys(B.produits);   // ce que la boutique fabrique ou vend (ex. Potion, Poison)
const AL_TYPES  = ['Ingrédient', ...AL_PRODUITS, 'Autre'];
const AL_TYPES_PLURIEL = { 'Ingrédient': 'Ingrédients', ...B.produits, 'Autre': 'Autres articles' };
const AL_UNITES = B.unites;

let alTab = 'commandes';        // commandes | contrats | caisse
let alStockTab = 'inventaire';  // inventaire | recettes | prix
let alCmdSel = null, alCtrSel = null, alRecSel = null;
let alCaissePeriode = 'tout';   // tout | mois | semaine
let _alLignes = [];             // lignes en cours d'édition dans une fenêtre
let _alMode = 'vente';          // vente (commande) | achat (fournisseur) | recette

// ── Outils ──────────────────────────────────────────────────────────
const al2 = v => Math.round(num(v) * 100) / 100;
const alQte = v => num(v).toLocaleString('fr-FR', { maximumFractionDigits: 2 }).replace(/\u202f/g, '\u00a0');
// Unité au pluriel à partir de 2 (« 2 fioles », « 1 fiole », « 0 unité »)
const alUnite = (u, q) => { u = u || 'unité'; return num(q) >= 2 && u !== 'g' && !/[sx]$/.test(u) ? u + (/eau$/.test(u) ? 'x' : 's') : u; };
const alItem = id => D.stock.find(s => s.id === id);
const alCmd = id => D.commandes.find(c => c.id === id);
const alCtr = id => D.contrats.find(c => c.id === id);
const alAchat = id => D.achats.find(a => a.id === id);
const alLignes = r => (Array.isArray(r?.lignes) ? r.lignes : []);
const alTotal = lignes => al2(lignes.reduce((t, l) => t + num(l.quantite) * num(l.prix), 0));
const alNom = l => alItem(l.item_id)?.nom || l.nom || '—';
const alType = it => (AL_TYPES.includes(it?.type) ? it.type : 'Autre');
const alTri = (a, b) => String(a.nom || '').localeCompare(String(b.nom || ''), 'fr');
const alBas = it => num(it.seuil) > 0 && num(it.quantite) <= num(it.seuil);
const alEnRetard = c => c.statut === AL_EN_COURS && !!c.date_livraison && c.date_livraison < today();
const alMontantPaye = c => al2(c.montant_paye != null ? c.montant_paye : c.total);
const alClone = x => JSON.parse(JSON.stringify(x ?? null));
// Montants : virgule décimale et espace des milliers (« 4,5 sept. », « 1 340 sept. »)
function alSept(v) { return alQte(v) + ' sept.'; }
function alSeptSigne(v) { const n = al2(v); return (n > 0 ? '+' : n < 0 ? '−' : '') + alSept(Math.abs(n)); }
function alPrix(v) { return num(v) > 0 ? alSept(v) : '<span class="muted-text">—</span>'; }
function alResume(lignes) {   // « 20 Lavande, 10 Racine nirn »
  return lignes.map(l => `${alQte(l.quantite)} ${alNom(l)}`).join(', ') || '—';
}

// Additionne les quantités par article : { item_id: ±quantité }
function alDeltas(lignes, signe = 1) {
  const d = {};
  lignes.forEach(l => { if (l.item_id && num(l.quantite)) d[l.item_id] = al2((d[l.item_id] || 0) + signe * num(l.quantite)); });
  return d;
}
const alInverse = d => Object.fromEntries(Object.entries(d).map(([k, v]) => [k, -v]));
const alDepuisListe = liste => Object.fromEntries((Array.isArray(liste) ? liste : []).filter(x => x.item_id).map(x => [x.item_id, num(x.quantite)]));
const alVersListe = d => Object.entries(d).filter(([, q]) => q).map(([item_id, quantite]) => ({ item_id, nom: alItem(item_id)?.nom || '', quantite: al2(quantite) }));

// Applique des variations de stock ({ item_id: delta }) en base, article par article.
// Renvoie ce qui a vraiment été appliqué (le stock ne descend jamais sous 0).
// En cas d'erreur, ce qui avait déjà été appliqué est annulé avant de remonter l'erreur.
async function alAppliquerStock(deltas) {
  const faits = {};
  try {
    for (const [id, d] of Object.entries(deltas)) {
      if (!id || !num(d)) continue;
      const { data, error } = await sb.rpc(T.ajuster, { p_id: id, p_delta: num(d) });
      if (error) throw error;
      if (data !== null && data !== undefined) faits[id] = al2(data);
    }
    return faits;
  } catch (e) {
    for (const [id, d] of Object.entries(faits)) {
      try { await sb.rpc(T.ajuster, { p_id: id, p_delta: -d }); } catch (_) { /* on remonte l'erreur d'origine */ }
    }
    throw e;
  }
}

// Message si les tables n'existent pas encore
function alManquant() {
  return `<div class="callout"><p><strong>${esc(B.nom)} : les données n'ont pas pu être chargées.</strong></p>
    <p>${isLogged()
      ? `Recharge la page. Si le message revient, vérifie dans Supabase que les tables <code>${T.stock}</code>, <code>${T.commandes}</code>, <code>${T.contrats}</code> et <code>${T.achats}</code> existent.`
      : 'Réessaie dans un moment.'}</p></div>`;
}
function alOnglets(liste, actif, fn) {
  return `<div class="tabs" role="tablist">${liste.map(([k, l]) =>
    `<button role="tab" aria-selected="${k === actif}" class="tab${k === actif ? ' active' : ''}" onclick="${fn}('${k}')">${l}</button>`).join('')}</div>`;
}
function alGroupeIndex(titre, liste, lien) {
  return liste.length ? `<div class="codex-group"><h3>${esc(titre)}</h3><ol>${liste.map(lien).join('')}</ol></div>` : '';
}

// ══════════════════════════════════════════════════════════════════════
//  Éditeur de lignes (commandes, contrats, achats, recettes)
// ══════════════════════════════════════════════════════════════════════
function alOptionsArticles(sel, exclure) {
  const ordre = _alMode === 'vente' ? [...AL_PRODUITS, 'Autre', 'Ingrédient'] : ['Ingrédient', 'Autre', ...AL_PRODUITS];
  const items = [...D.stock].filter(i => i.id !== exclure).sort(alTri);
  const groupes = ordre.map(t => {
    const l = items.filter(i => alType(i) === t);
    return l.length ? `<optgroup label="${esc(AL_TYPES_PLURIEL[t])}">${l.map(i =>
      `<option value="${i.id}"${i.id === sel ? ' selected' : ''}>${esc(i.nom)}</option>`).join('')}</optgroup>` : '';
  }).join('');
  const premier = _alMode === 'recette'
    ? `<option value=""${!sel ? ' selected' : ''}>Choisir un ingrédient…</option>`
    : `<option value=""${!sel ? ' selected' : ''}>Article hors stock…</option>`;
  return premier + groupes;
}

function alEditeurLignes() {
  const prix = _alMode !== 'recette';
  return `<div class="al-lignes-head"><span class="al-h-art">Article</span><span class="al-h-num">Quantité</span>${prix ? '<span class="al-h-num">Prix unitaire</span>' : ''}<span class="al-h-x"></span></div>
    <div id="al-lignes"></div>
    <button type="button" class="btn btn-ghost" style="margin-top:.4rem" onclick="${NS}.alAjouterLigne()">+ Ajouter ${_alMode === 'recette' ? 'un ingrédient' : 'un article'}</button>
    ${prix ? '<p class="al-total-edit">Total : <strong id="al-total">0 sept.</strong></p>' : ''}`;
}

function alRafraichirLignes(exclure) {
  const box = document.getElementById('al-lignes');
  if (!box) return;
  const prix = _alMode !== 'recette';
  box.innerHTML = _alLignes.map((l, i) => `
    <div class="ing-row al-ligne">
      <select class="al-item" aria-label="Article" onchange="${NS}.alChoixArticle(${i})">${alOptionsArticles(l.item_id || '', exclure)}</select>
      ${_alMode === 'recette' ? '' : `<input class="al-nom" placeholder="Nom de l'article" aria-label="Nom de l'article hors stock" value="${esc(l.nom || '')}"${l.item_id ? ' hidden' : ''}>`}
      <input class="al-qte" type="number" min="0" step="any" inputmode="decimal" aria-label="Quantité" placeholder="Qté" value="${l.quantite === '' || l.quantite == null ? '' : num(l.quantite)}" oninput="${NS}.alMajTotal()">
      ${prix ? `<input class="al-prix" type="number" min="0" step="any" inputmode="decimal" aria-label="Prix unitaire" placeholder="Prix" value="${l.prix === '' || l.prix == null ? '' : num(l.prix)}" oninput="${NS}.alMajTotal()">` : ''}
      <button type="button" class="icon-btn danger" aria-label="Retirer la ligne" onclick="${NS}.alRetirerLigne(${i})">✕</button>
    </div>`).join('') || '<p class="muted-text">Aucune ligne pour le moment.</p>';
  box.dataset.exclure = exclure || '';
  alMajTotal();
}

function alLireLignes() {
  document.querySelectorAll('#al-lignes .al-ligne').forEach((el, i) => {
    const l = _alLignes[i];
    if (!l) return;
    l.item_id = el.querySelector('.al-item').value || null;
    const nomEl = el.querySelector('.al-nom');
    l.nom = l.item_id ? (alItem(l.item_id)?.nom || '') : (nomEl ? nomEl.value.trim() : '');
    l.quantite = el.querySelector('.al-qte').value === '' ? '' : num(el.querySelector('.al-qte').value);
    const p = el.querySelector('.al-prix');
    if (p) l.prix = p.value === '' ? '' : num(p.value);
  });
}

function alMajTotal() {
  const out = document.getElementById('al-total');
  if (!out) return;
  const t = [...document.querySelectorAll('#al-lignes .al-ligne')].reduce((s, el) =>
    s + num(el.querySelector('.al-qte')?.value) * num(el.querySelector('.al-prix')?.value), 0);
  out.textContent = alSept(al2(t));
}

function alChoixArticle(i) {
  alLireLignes();
  const l = _alLignes[i];
  const it = alItem(l.item_id);
  // Prix proposé : prix de vente pour une commande, prix d'achat pour un fournisseur
  if (it && _alMode !== 'recette') {
    const p = _alMode === 'vente' ? it.prix_vente : it.prix_achat;
    if (num(p) > 0) l.prix = num(p);
  }
  alRafraichirLignes(document.getElementById('al-lignes')?.dataset.exclure);
}
function alAjouterLigne() {
  alLireLignes();
  _alLignes.push({ item_id: null, nom: '', quantite: 1, prix: '' });
  alRafraichirLignes(document.getElementById('al-lignes')?.dataset.exclure);
}
function alRetirerLigne(i) {
  alLireLignes();
  _alLignes.splice(i, 1);
  alRafraichirLignes(document.getElementById('al-lignes')?.dataset.exclure);
}

// Lignes valides, prêtes à enregistrer (ou un message d'erreur)
function alLignesPropres() {
  alLireLignes();
  const lignes = [];
  for (const l of _alLignes) {
    const vide = !l.item_id && !String(l.nom || '').trim();
    if (vide && !num(l.quantite) && !num(l.prix)) continue;          // ligne laissée vide : ignorée
    if (vide) return { erreur: _alMode === 'recette' ? 'Choisis un ingrédient du stock sur chaque ligne.' : 'Choisis un article (ou donne un nom à l\'article hors stock) sur chaque ligne.' };
    if (!(num(l.quantite) > 0)) return { erreur: `Indique une quantité pour « ${alNom(l)} ».` };
    const ligne = { item_id: l.item_id || null, nom: l.item_id ? (alItem(l.item_id)?.nom || l.nom) : String(l.nom).trim(), quantite: al2(l.quantite) };
    if (_alMode !== 'recette') ligne.prix = al2(l.prix);
    lignes.push(ligne);
  }
  return { lignes };
}

// ══════════════════════════════════════════════════════════════════════
//  SECTION « CONTRATS & COMMANDES »
// ══════════════════════════════════════════════════════════════════════
RENDERERS[S.commandes] = () => {
  const head = sectionHead(SECTIONS[S.commandes].label, X.introCommandes);
  if (!D.ok) return head + alManquant();
  const onglets = [['commandes', 'Commandes clients'], ['contrats', 'Contrats fournisseurs'], ['caisse', 'Caisse']];
  const corps = alTab === 'contrats' ? alRenderContrats() : alTab === 'caisse' ? alRenderCaisse() : alRenderCommandes();
  return `${head}${alIndicateurs()}${alOnglets(onglets, alTab, `${NS}.alSetTab`)}${corps}
    ${sectionHistory([T.commandes, T.contrats, T.achats])}`;
};
function alSetTab(k) { alTab = k; renderActive(); }

function alIndicateurs() {
  const cmds = D.commandes;
  const enCours = cmds.filter(c => c.statut === AL_EN_COURS);
  const retard = enCours.filter(alEnRetard).length;
  const aEncaisser = cmds.filter(c => c.statut === AL_LIVREE && !c.paye);
  const aPayer = D.achats.filter(a => !a.paye);
  const mvts = alMouvements();
  const solde = al2(mvts.reduce((s, m) => s + m.entree - m.sortie, 0));
  const somme = (l, f) => al2(l.reduce((s, x) => s + num(f(x)), 0));
  return `<div class="summary-strip">
    <div${retard ? ' class="alert"' : ''}><span>Commandes en préparation</span><strong>${enCours.length}${retard ? ` <small>dont ${retard} en retard</small>` : ''}</strong></div>
    <div><span>À encaisser (livrées)</span><strong>${alSept(somme(aEncaisser, c => c.total))}${aEncaisser.length ? ` <small>${aEncaisser.length}&nbsp;cmd.</small>` : ''}</strong></div>
    <div><span>À payer aux fournisseurs</span><strong>${alSept(somme(aPayer, a => a.total))}</strong></div>
    <div><span>Contrats actifs</span><strong>${D.contrats.filter(c => c.statut === 'Actif').length}</strong></div>
    <div class="ruled${solde < 0 ? ' alert' : ''}"><span>${esc(X.caisse)}</span><strong>${alSeptSigne(solde)}</strong></div>
  </div>`;
}

// ── Commandes clients ───────────────────────────────────────────────
function alRenderCommandes() {
  const edit = canEdit(S.commandes);
  const cmds = D.commandes;
  const parLivraison = (a, b) => String(a.date_livraison || '9999').localeCompare(String(b.date_livraison || '9999'));
  const groupes = [
    ['En préparation', cmds.filter(c => c.statut !== AL_LIVREE && c.statut !== AL_ANNULEE).sort(parLivraison)],
    ['Livrées — à encaisser', cmds.filter(c => c.statut === AL_LIVREE && !c.paye)],
    ['Terminées', cmds.filter(c => c.statut === AL_LIVREE && c.paye)],
    ['Annulées', cmds.filter(c => c.statut === AL_ANNULEE)],
  ];
  if (!alCmdSel || !alCmd(alCmdSel)) alCmdSel = groupes.find(([, l]) => l.length)?.[1][0]?.id || null;

  const lien = c => {
    const ref = c.statut === AL_LIVREE ? (c.date_livree ? `livrée le ${fmtDate(c.date_livree)}` : 'livrée')
      : c.date_livraison ? `pour le ${fmtDate(c.date_livraison)}` : '';
    return `<li data-s="${esc(norm([c.client, alResume(alLignes(c))].join(' ')))}">
      <button class="codex-link${c.id === alCmdSel ? ' active' : ''}" onclick="${NS}.alOuvrirCommande('${c.id}')">
        ${esc(c.client)} <span class="ref${alEnRetard(c) ? ' al-late' : ''}">${alEnRetard(c) ? 'en retard · ' : ''}${esc(ref)}</span>
      </button></li>`;
  };
  const index = groupes.map(([t, l]) => alGroupeIndex(t, l, lien)).join('')
    || `<p class="muted-text" style="padding:.5rem">${edit ? 'Aucune commande. Ajoute la première.' : 'Aucune commande enregistrée.'}</p>`;
  const c = alCmd(alCmdSel);
  return `<div class="codex">
    <aside class="codex-index">
      <input type="search" id="alc-q" class="search" placeholder="${esc(X.chercherCommande)}" oninput="${NS}.alFiltrerIndex('alc-q')" aria-label="Chercher une commande">
      ${edit ? `<button class="btn btn-primary block" onclick="${NS}.alEditCommande()">Nouvelle commande</button>` : ''}
      <nav>${index}</nav>
    </aside>
    ${c ? alPageCommande(c, edit) : `<div class="codex-empty"><p>${edit ? 'Ajoute ta première commande.' : 'Aucune commande sélectionnée.'}</p></div>`}
  </div>`;
}

function alFiltrerIndex(inputId) {
  const q = norm(document.getElementById(inputId)?.value || '');
  document.querySelectorAll('.codex-index .codex-group').forEach(g => {
    let n = 0;
    g.querySelectorAll('li[data-s]').forEach(li => { const ok = !q || li.dataset.s.includes(q); li.hidden = !ok; if (ok) n++; });
    g.hidden = !n;
  });
}
function alOuvrirCommande(id) { alCmdSel = id; alTab = 'commandes'; renderActive(); }

function alPageCommande(c, edit) {
  const lignes = alLignes(c);
  const enCours = c.statut !== AL_LIVREE && c.statut !== AL_ANNULEE;
  const besoins = alDeltas(lignes);
  const pills = [
    `<span class="pill ${c.statut === AL_LIVREE ? 'pill-actif' : c.statut === AL_ANNULEE ? 'pill-ferme' : ''}">${esc(c.statut || AL_EN_COURS)}</span>`,
    c.paye ? '<span class="pill pill-paye">Payée</span>' : c.statut === AL_LIVREE ? '<span class="pill pill-apayer">À encaisser</span>' : '',
    alEnRetard(c) ? '<span class="pill pill-retard">En retard</span>' : '',
  ].filter(Boolean).join(' ');
  const meta = [
    c.date_commande ? `Commandée le ${fmtDate(c.date_commande)}` : '',
    c.date_livraison ? `Livraison prévue le ${fmtDate(c.date_livraison)}` : '',
    c.date_livree ? `Livrée le ${fmtDate(c.date_livree)}` : '',
    c.paye ? `Payée le ${fmtDate(c.date_paiement)}${alMontantPaye(c) !== al2(c.total) ? ` (${alSept(alMontantPaye(c))})` : ''}` : '',
  ].filter(Boolean).join(' · ');
  const rows = lignes.map(l => {
    const it = alItem(l.item_id);
    const manque = enCours && it && num(it.quantite) < num(besoins[l.item_id]);
    return `<tr>
      <td>${esc(alNom(l))}${!l.item_id ? ' <span class="note-inline">hors stock</span>' : ''}</td>
      <td class="num">${alQte(l.quantite)}</td>
      ${enCours ? `<td class="num">${it ? `<span class="${manque ? 'al-bas' : ''}">${alQte(it.quantite)}</span>` : '<span class="muted-text">—</span>'}</td>` : ''}
      <td class="num al-opt">${alSept(l.prix)}</td>
      <td class="num">${alSept(al2(num(l.quantite) * num(l.prix)))}</td>
    </tr>`;
  }).join('');
  const cols = enCours ? 5 : 4;
  const boutons = !edit ? '' : [
    enCours ? `<button class="btn btn-primary" onclick="${NS}.alLivrer('${c.id}')">Livrer</button>` : '',
    !c.paye && c.statut !== AL_ANNULEE ? `<button class="btn btn-primary" onclick="${NS}.alEncaisser('${c.id}')">Encaisser</button>` : '',
    `<button class="btn btn-ghost" onclick="${NS}.alEditCommande('${c.id}')">Modifier</button>`,
    `<button class="btn btn-ghost" onclick="${NS}.alEditCommande(null,'${c.id}')">Nouvelle commande identique</button>`,
    c.statut === AL_LIVREE ? `<button class="btn btn-ghost" onclick="${NS}.alAnnulerLivraison('${c.id}')">Annuler la livraison</button>` : '',
    c.paye ? `<button class="btn btn-ghost" onclick="${NS}.alAnnulerEncaissement('${c.id}')">Annuler l'encaissement</button>` : '',
    enCours ? `<button class="btn btn-ghost" onclick="${NS}.alStatutCommande('${c.id}','${AL_ANNULEE}')">Annuler la commande</button>` : '',
    c.statut === AL_ANNULEE ? `<button class="btn btn-ghost" onclick="${NS}.alStatutCommande('${c.id}','${AL_EN_COURS}')">Rouvrir la commande</button>` : '',
    `<button class="btn btn-ghost danger" onclick="${NS}.alSupprimerCommande('${c.id}')">Supprimer</button>`,
  ].filter(Boolean).join('');
  return `<article class="codex-page">
    <p class="codex-recueil">${pills}</p>
    <h3>${esc(c.client)}</h3>
    ${meta ? `<p class="al-meta">${meta}</p>` : ''}
    <div class="table-wrap"><table class="ledger ing-view" style="margin-top:1rem">
      <thead><tr><th>Article</th><th class="num">Quantité</th>${enCours ? '<th class="num">En stock</th>' : ''}<th class="num al-opt">Prix unitaire</th><th class="num">Total</th></tr></thead>
      <tbody>${rows || `<tr class="empty"><td colspan="${cols}">Aucun article.</td></tr>`}</tbody>
      <tfoot><tr class="total"><td colspan="${cols - 2}">Total de la commande</td><td class="al-opt"></td><td class="num">${alSept(c.total)}</td></tr></tfoot>
    </table></div>
    ${c.notes ? `<p class="codex-source" style="margin-top:1.2rem;white-space:pre-line">${esc(c.notes)}</p>` : ''}
    ${boutons ? `<div class="codex-actions al-actions">${boutons}</div>` : ''}
  </article>`;
}

function alEditCommande(id, copieDe) {
  if (!canEdit(S.commandes)) return;
  const row = id ? alCmd(id) : null;
  const source = row || (copieDe ? alCmd(copieDe) : null);
  const verrou = !!row && row.statut === AL_LIVREE;
  _alMode = 'vente';
  _alLignes = source ? alClone(alLignes(source)) : [];
  if (!verrou && !_alLignes.length) _alLignes.push({ item_id: null, nom: '', quantite: 1, prix: '' });
  const lignesFigees = verrou ? `<p class="modal-warn">Commande déjà livrée : pour changer les articles, annule d'abord la livraison.</p>
    <p>${esc(alResume(_alLignes))} — <strong>${alSept(row.total)}</strong></p>` : alEditeurLignes();
  openModal({
    title: row ? `Modifier — commande de ${row.client}` : copieDe ? 'Nouvelle commande (copie)' : 'Nouvelle commande',
    wide: true,
    body: `<div class="form-grid">
      <div class="field"><label for="alc-client">Client <span class="req">*</span></label>
        <input id="alc-client" value="${esc(source?.client || '')}" placeholder="ex : ${esc(X.exClient)}"></div>
      <div class="field"><label for="alc-date">Date de la commande</label>
        <input id="alc-date" type="date" value="${row?.date_commande || today()}"></div>
      <div class="field"><label for="alc-livr">Livraison prévue le</label>
        <input id="alc-livr" type="date" value="${row?.date_livraison || ''}"></div>
      <div class="field full"><label for="alc-notes">Notes</label>
        <textarea id="alc-notes" rows="2">${esc(row?.notes || '')}</textarea></div>
    </div>
    <h4 class="al-sous-titre">Articles commandés</h4>
    ${lignesFigees}`,
    okLabel: row ? 'Enregistrer' : 'Créer la commande',
    onOk: async () => {
      const client = document.getElementById('alc-client').value.trim();
      if (!client) return modalError('Le nom du client est obligatoire.');
      const data = {
        client,
        libelle: `Commande — ${client}`,
        date_commande: document.getElementById('alc-date').value || today(),
        date_livraison: document.getElementById('alc-livr').value || null,
        notes: document.getElementById('alc-notes').value.trim() || null,
      };
      if (!verrou) {
        const { lignes, erreur } = alLignesPropres();
        if (erreur) return modalError(erreur);
        if (!lignes.length) return modalError('Ajoute au moins un article à la commande.');
        data.lignes = lignes;
        data.total = alTotal(lignes);
      }
      let saved;
      if (row) saved = await apiUpdate(T.commandes, row.id, data);
      else saved = await apiInsert(T.commandes, { ...data, statut: AL_EN_COURS });
      toast(row ? 'Commande modifiée.' : 'Commande créée.');
      if (saved?.id) alCmdSel = saved.id;
      await reload();
    },
  });
  if (!verrou) setTimeout(() => alRafraichirLignes(), 10);
}

// Livrer : les articles en stock sont retirés (jamais sous 0), et on garde ce qui a été retiré
// pour pouvoir annuler la livraison exactement.
async function alLivrer(id) {
  const c = alCmd(id);
  if (!c || !canEdit(S.commandes) || c.statut === AL_LIVREE || c.statut === AL_ANNULEE) return;
  const besoins = alDeltas(alLignes(c));
  const manques = Object.entries(besoins).map(([iid, q]) => {
    const it = alItem(iid);
    return it && num(it.quantite) < q ? `${it.nom} (il en manque ${alQte(q - num(it.quantite))})` : null;
  }).filter(Boolean);
  const msg = manques.length
    ? `Stock insuffisant : ${manques.join(', ')}. Livrer quand même ? Le stock de ces articles tombera à 0.`
    : `Livrer la commande de ${c.client} ? Les articles seront retirés du stock.`;
  if (!await confirmBox(msg, 'Livrer')) return;
  try {
    const faits = await alAppliquerStock(alInverse(besoins));
    try {
      await apiUpdate(T.commandes, c.id, { statut: AL_LIVREE, date_livree: today(), stock_retire: alVersListe(alInverse(faits)) });
    } catch (e) { await alAppliquerStock(alInverse(faits)); throw e; }
    toast(`Commande de ${c.client} livrée.`);
  } catch (e) { toast(errMsg(e), 'err'); }
  await reload();
}

async function alAnnulerLivraison(id) {
  const c = alCmd(id);
  if (!c || !canEdit(S.commandes) || c.statut !== AL_LIVREE) return;
  const remis = alDepuisListe(c.stock_retire);
  const detail = alVersListe(remis).map(x => `${alQte(x.quantite)} ${x.nom || '?'}`).join(', ');
  if (!await confirmBox(`Annuler la livraison de la commande de ${c.client} ?${detail ? ` Seront remis en stock : ${detail}.` : ''}`, 'Annuler la livraison')) return;
  try {
    const faits = await alAppliquerStock(remis);
    try {
      await apiUpdate(T.commandes, c.id, { statut: AL_EN_COURS, date_livree: null, stock_retire: null });
    } catch (e) { await alAppliquerStock(alInverse(faits)); throw e; }
    toast('Livraison annulée, articles remis en stock.');
  } catch (e) { toast(errMsg(e), 'err'); }
  await reload();
}

function alEncaisser(id) {
  const c = alCmd(id);
  if (!c || !canEdit(S.commandes)) return;
  openModal({
    title: `Encaisser — commande de ${c.client}`,
    body: `<div class="form-grid">
      <div class="field"><label for="ale-date">Date du paiement</label><input id="ale-date" type="date" value="${today()}"></div>
      <div class="field"><label for="ale-mt">Montant reçu (septims)</label>
        <input id="ale-mt" type="number" min="0" step="any" inputmode="decimal" value="${al2(c.total)}">
        <small>Total de la commande : ${alSept(c.total)}. Change-le en cas de remise.</small></div>
    </div>`,
    okLabel: 'Encaisser',
    onOk: async () => {
      const mt = document.getElementById('ale-mt').value;
      if (mt === '' || num(mt) < 0) return modalError('Indique le montant reçu.');
      await apiUpdate(T.commandes, c.id, { paye: true, date_paiement: document.getElementById('ale-date').value || today(), montant_paye: al2(mt) });
      toast(`${alSept(al2(mt))} encaissés.`);
      await reload();
    },
  });
}

async function alAnnulerEncaissement(id) {
  const c = alCmd(id);
  if (!c || !canEdit(S.commandes)) return;
  if (!await confirmBox(`Annuler l'encaissement de la commande de ${c.client} (${alSept(alMontantPaye(c))}) ?`, "Annuler l'encaissement")) return;
  try {
    await apiUpdate(T.commandes, c.id, { paye: false, date_paiement: null, montant_paye: null });
    toast('Encaissement annulé.');
  } catch (e) { toast(errMsg(e), 'err'); }
  await reload();
}

async function alStatutCommande(id, statut) {
  const c = alCmd(id);
  if (!c || !canEdit(S.commandes)) return;
  if (statut === AL_ANNULEE) {
    const msg = `Annuler la commande de ${c.client} ?` + (c.paye ? " Elle reste comptée comme encaissée : annule aussi l'encaissement si le client a été remboursé." : '');
    if (!await confirmBox(msg, 'Annuler la commande')) return;
  }
  try {
    await apiUpdate(T.commandes, c.id, { statut });
    toast(statut === AL_ANNULEE ? 'Commande annulée.' : 'Commande rouverte.');
  } catch (e) { toast(errMsg(e), 'err'); }
  await reload();
}

function alSupprimerCommande(id) {
  const c = alCmd(id);
  if (!c || !canEdit(S.commandes)) return;
  const retire = alDepuisListe(c.stock_retire);
  const avecStock = c.statut === AL_LIVREE && Object.keys(retire).length;
  openModal({
    title: 'Supprimer la commande',
    body: `<p class="modal-text">Supprimer la commande de « ${esc(c.client)} » ? Tu pourras la rétablir depuis l'historique.</p>
      ${avecStock ? `<div class="field field-check" style="margin-top:.8rem"><label><input type="checkbox" id="als-remettre"> Remettre en stock les articles livrés (${esc(alVersListe(retire).map(x => `${alQte(x.quantite)} ${x.nom}`).join(', '))})</label>
        <small>Pour corriger une erreur de livraison, utilise plutôt « Annuler la livraison ».</small></div>` : ''}
      ${c.paye ? '<p class="modal-warn">Son encaissement disparaîtra aussi de la caisse.</p>' : ''}`,
    okLabel: 'Supprimer',
    danger: true,
    onOk: async () => {
      const remettre = !!document.getElementById('als-remettre')?.checked;
      const faits = remettre ? await alAppliquerStock(retire) : {};
      try { await apiDelete(T.commandes, c.id); }
      catch (e) { if (remettre) await alAppliquerStock(alInverse(faits)); throw e; }
      toast('Commande supprimée.');
      alCmdSel = null;
      await reload();
    },
  });
}

// ── Contrats fournisseurs ───────────────────────────────────────────
function alRenderContrats() {
  const edit = canEdit(S.commandes);
  const ctrs = D.contrats;
  const actifs = ctrs.filter(c => c.statut === 'Actif');
  const autres = ctrs.filter(c => c.statut !== 'Actif');
  if (!alCtrSel || !alCtr(alCtrSel)) alCtrSel = (actifs[0] || autres[0])?.id || null;
  const lien = c => `<li data-s="${esc(norm([c.fournisseur, alResume(alLignes(c))].join(' ')))}">
    <button class="codex-link${c.id === alCtrSel ? ' active' : ''}" onclick="${NS}.alOuvrirContrat('${c.id}')">
      ${esc(c.fournisseur)}${c.frequence ? ` <span class="ref">${esc(c.frequence)}</span>` : ''}
    </button></li>`;
  const horsContrat = D.achats.filter(a => !a.contrat_id || !alCtr(a.contrat_id));
  const index = alGroupeIndex('Actifs', actifs, lien) + alGroupeIndex('Suspendus / Terminés', autres, lien)
    || `<p class="muted-text" style="padding:.5rem">${edit ? 'Aucun contrat. Ajoute le premier.' : 'Aucun contrat enregistré.'}</p>`;
  const c = alCtr(alCtrSel);
  return `<div class="codex">
    <aside class="codex-index">
      <input type="search" id="alf-q" class="search" placeholder="Chercher un fournisseur…" oninput="${NS}.alFiltrerIndex('alf-q')" aria-label="Chercher un contrat">
      ${edit ? `<button class="btn btn-primary block" onclick="${NS}.alEditContrat()">Nouveau contrat</button>
        <button class="btn btn-ghost block" style="margin-top:.4rem" onclick="${NS}.alEditAchat()">Achat hors contrat</button>` : ''}
      <nav>${index}</nav>
      ${horsContrat.length ? `<p class="muted-text" style="padding:.5rem .2rem 0;font-size:.92rem">${horsContrat.length} achat${horsContrat.length > 1 ? 's' : ''} hors contrat : voir l'onglet <button class="link" onclick="${NS}.alSetTab('caisse')">Caisse</button>.</p>` : ''}
    </aside>
    ${c ? alPageContrat(c, edit) : `<div class="codex-empty"><p>${edit ? 'Ajoute ton premier contrat fournisseur.' : 'Aucun contrat sélectionné.'}</p></div>`}
  </div>`;
}
function alOuvrirContrat(id) { alCtrSel = id; alTab = 'contrats'; renderActive(); }

function alLigneAchat(a, edit, avecFournisseur) {
  return `<tr>
    <td>${fmtDate(a.date_achat)}</td>
    ${avecFournisseur ? `<td>${esc(a.fournisseur)}${a.contrat_id && alCtr(a.contrat_id) ? '' : ' <span class="note-inline">hors contrat</span>'}</td>` : ''}
    <td>${esc(alResume(alLignes(a)))}</td>
    <td class="num">${alSept(a.total)}</td>
    <td>${a.paye ? `<span class="pill pill-paye">Payée${a.date_paiement ? ` le ${fmtDate(a.date_paiement)}` : ''}</span>` : '<span class="pill pill-apayer">À payer</span>'}</td>
    ${edit ? `<td class="actions">
      ${a.paye ? '' : `<button class="btn btn-small btn-ghost" onclick="${NS}.alPayerAchat('${a.id}')">Payer</button>`}
      <button class="icon-btn" title="Modifier" aria-label="Modifier" onclick="${NS}.alEditAchat('${a.id}')">✎</button>
      <button class="icon-btn danger" title="Supprimer" aria-label="Supprimer" onclick="${NS}.alSupprimerAchat('${a.id}')">✕</button>
    </td>` : ''}
  </tr>`;
}

function alPageContrat(c, edit) {
  const lignes = alLignes(c);
  const achats = D.achats.filter(a => a.contrat_id === c.id).sort((a, b) => String(b.date_achat).localeCompare(String(a.date_achat)));
  const recu = al2(achats.reduce((s, a) => s + num(a.total), 0));
  const reste = al2(achats.filter(a => !a.paye).reduce((s, a) => s + num(a.total), 0));
  const meta = [
    c.date_debut ? `Signé le ${fmtDate(c.date_debut)}` : '',
    c.date_fin ? `Jusqu'au ${fmtDate(c.date_fin)}` : '',
    c.frequence ? `Livraison : ${esc(c.frequence.toLowerCase())}` : '',
  ].filter(Boolean).join(' · ');
  return `<article class="codex-page">
    <p class="codex-recueil"><span class="pill pill-${norm(c.statut)}">${esc(c.statut)}</span></p>
    <h3>${esc(c.fournisseur)}</h3>
    ${meta ? `<p class="al-meta">${meta}</p>` : ''}
    <h4 class="al-sous-titre">À chaque livraison</h4>
    <div class="table-wrap"><table class="ledger ing-view">
      <thead><tr><th>Article</th><th class="num">Quantité</th><th class="num">Prix convenu</th><th class="num">Total</th></tr></thead>
      <tbody>${lignes.map(l => `<tr><td>${esc(alNom(l))}</td><td class="num">${alQte(l.quantite)}</td><td class="num">${alSept(l.prix)}</td><td class="num">${alSept(al2(num(l.quantite) * num(l.prix)))}</td></tr>`).join('')
        || '<tr class="empty"><td colspan="4">Aucun article renseigné.</td></tr>'}</tbody>
      <tfoot><tr class="total"><td colspan="3">Total par livraison</td><td class="num">${alSept(alTotal(lignes))}</td></tr></tfoot>
    </table></div>
    ${c.notes ? `<p class="codex-source" style="margin-top:1rem;white-space:pre-line">${esc(c.notes)}</p>` : ''}
    <h4 class="al-sous-titre">Livraisons reçues${achats.length ? ` (${achats.length})` : ''}</h4>
    ${achats.length ? `<div class="table-wrap"><table class="ledger compact">
      <thead><tr><th>Date</th><th>Articles</th><th class="num">Montant</th><th>Paiement</th>${edit ? '<th class="actions"><span class="sr-only">Actions</span></th>' : ''}</tr></thead>
      <tbody>${achats.map(a => alLigneAchat(a, edit, false)).join('')}</tbody>
      <tfoot><tr class="subtotal"><td colspan="2">Total reçu</td><td class="num">${alSept(recu)}</td><td colspan="${edit ? 2 : 1}">${reste ? `Reste à payer : <strong>${alSept(reste)}</strong>` : 'Tout est payé'}</td></tr></tfoot>
    </table></div>` : '<p class="muted-text">Aucune livraison reçue pour ce contrat.</p>'}
    ${edit ? `<div class="codex-actions al-actions">
      <button class="btn btn-primary" onclick="${NS}.alEditAchat(null,'${c.id}')">Réceptionner une livraison</button>
      <button class="btn btn-ghost" onclick="${NS}.alEditContrat('${c.id}')">Modifier</button>
      <button class="btn btn-ghost danger" onclick="${NS}.alSupprimerContrat('${c.id}')">Supprimer</button>
    </div>` : ''}
  </article>`;
}

function alEditContrat(id) {
  if (!canEdit(S.commandes)) return;
  const row = id ? alCtr(id) : null;
  _alMode = 'achat';
  _alLignes = row ? alClone(alLignes(row)) : [{ item_id: null, nom: '', quantite: 1, prix: '' }];
  openModal({
    title: row ? `Modifier — contrat ${row.fournisseur}` : 'Nouveau contrat fournisseur',
    wide: true,
    body: `<div class="form-grid">
      <div class="field"><label for="alk-four">Fournisseur <span class="req">*</span></label>
        <input id="alk-four" value="${esc(row?.fournisseur || '')}" placeholder="ex : ${esc(X.exFournisseur)}"></div>
      <div class="field"><label for="alk-statut">Statut</label>
        <select id="alk-statut">${AL_CTR_STATUTS.map(s => `<option${s === (row?.statut || 'Actif') ? ' selected' : ''}>${s}</option>`).join('')}</select></div>
      <div class="field"><label for="alk-debut">Signé le</label><input id="alk-debut" type="date" value="${row?.date_debut || today()}"></div>
      <div class="field"><label for="alk-fin">Jusqu'au</label><input id="alk-fin" type="date" value="${row?.date_fin || ''}"></div>
      <div class="field"><label for="alk-freq">Fréquence des livraisons</label>
        <input id="alk-freq" list="alk-freq-dl" value="${esc(row?.frequence || '')}" placeholder="ex : Chaque semaine">
        <datalist id="alk-freq-dl">${AL_FREQUENCES.map(f => `<option value="${esc(f)}">`).join('')}</datalist></div>
      <div class="field full"><label for="alk-notes">Conditions / notes</label><textarea id="alk-notes" rows="2">${esc(row?.notes || '')}</textarea></div>
    </div>
    <h4 class="al-sous-titre">Ce qui est livré à chaque livraison</h4>
    ${alEditeurLignes()}`,
    okLabel: row ? 'Enregistrer' : 'Créer le contrat',
    onOk: async () => {
      const fournisseur = document.getElementById('alk-four').value.trim();
      if (!fournisseur) return modalError('Le nom du fournisseur est obligatoire.');
      const { lignes, erreur } = alLignesPropres();
      if (erreur) return modalError(erreur);
      const data = {
        fournisseur,
        libelle: `Contrat — ${fournisseur}`,
        statut: document.getElementById('alk-statut').value,
        date_debut: document.getElementById('alk-debut').value || null,
        date_fin: document.getElementById('alk-fin').value || null,
        frequence: document.getElementById('alk-freq').value.trim() || null,
        notes: document.getElementById('alk-notes').value.trim() || null,
        lignes,
      };
      const saved = row ? await apiUpdate(T.contrats, row.id, data) : await apiInsert(T.contrats, data);
      toast(row ? 'Contrat modifié.' : 'Contrat créé.');
      if (saved?.id) alCtrSel = saved.id;
      await reload();
    },
  });
  setTimeout(() => alRafraichirLignes(), 10);
}

function alSupprimerContrat(id) {
  const c = alCtr(id);
  if (!c) return;
  const n = D.achats.filter(a => a.contrat_id === id).length;
  removeRow({ table: T.contrats, section: S.commandes, id, label: `Contrat — ${c.fournisseur}${n ? ` (ses ${n} livraison${n > 1 ? 's' : ''} restent dans la caisse, comme achats hors contrat)` : ''}`,
    after: async () => { alCtrSel = null; await reload(); } });
}

// Réception d'une livraison (contrat) ou achat hors contrat : les quantités reçues sont ajoutées au stock.
// En modification, seul l'écart avec ce qui avait déjà été ajouté est appliqué.
function alEditAchat(id, contratId) {
  if (!canEdit(S.commandes)) return;
  const row = id ? alAchat(id) : null;
  const ctr = alCtr(row ? row.contrat_id : contratId);
  _alMode = 'achat';
  _alLignes = row ? alClone(alLignes(row)) : ctr ? alClone(alLignes(ctr)) : [{ item_id: null, nom: '', quantite: 1, prix: '' }];
  if (!_alLignes.length) _alLignes.push({ item_id: null, nom: '', quantite: 1, prix: '' });
  const titre = row ? `Modifier — achat du ${fmtDate(row.date_achat)}` : ctr ? `Réceptionner une livraison — ${ctr.fournisseur}` : 'Achat hors contrat';
  openModal({
    title: titre,
    wide: true,
    body: `<div class="form-grid">
      <div class="field"><label for="ala-four">Fournisseur <span class="req">*</span></label>
        <input id="ala-four" value="${esc(row?.fournisseur || ctr?.fournisseur || '')}"${ctr ? ' readonly' : ''}></div>
      <div class="field"><label for="ala-date">Reçu le</label><input id="ala-date" type="date" value="${row?.date_achat || today()}"></div>
      <div class="field field-check"><label><input type="checkbox" id="ala-paye"${(row ? row.paye : true) ? ' checked' : ''}> Déjà payé</label>
        <small>Décoche si le fournisseur sera payé plus tard.</small></div>
      <div class="field full"><label for="ala-notes">Notes</label><textarea id="ala-notes" rows="2">${esc(row?.notes || '')}</textarea></div>
    </div>
    <h4 class="al-sous-titre">Articles reçus</h4>
    <p class="muted-text" style="margin:-.2rem 0 .5rem;font-size:.92rem">Les articles en stock reçoivent ces quantités automatiquement.</p>
    ${alEditeurLignes()}`,
    okLabel: row ? 'Enregistrer' : 'Enregistrer la réception',
    onOk: async () => {
      const fournisseur = document.getElementById('ala-four').value.trim();
      if (!fournisseur) return modalError('Le nom du fournisseur est obligatoire.');
      const { lignes, erreur } = alLignesPropres();
      if (erreur) return modalError(erreur);
      if (!lignes.length) return modalError('Ajoute au moins un article reçu.');
      const date = document.getElementById('ala-date').value || today();
      const paye = document.getElementById('ala-paye').checked;
      // Écart de stock à appliquer : (nouvelles quantités) − (ce qui avait déjà été ajouté)
      const avant = alDepuisListe(row?.stock_ajoute);
      const apres = alDeltas(lignes);
      const ecart = {};
      new Set([...Object.keys(avant), ...Object.keys(apres)]).forEach(k => { const d = al2((apres[k] || 0) - (avant[k] || 0)); if (d) ecart[k] = d; });
      const faits = await alAppliquerStock(ecart);
      const ajoute = { ...avant };
      Object.entries(faits).forEach(([k, d]) => { ajoute[k] = al2((ajoute[k] || 0) + d); });
      const data = {
        fournisseur,
        libelle: `Achat — ${fournisseur}`,
        contrat_id: ctr?.id || null,
        date_achat: date,
        lignes,
        total: alTotal(lignes),
        paye,
        date_paiement: paye ? (row?.paye && row.date_paiement ? row.date_paiement : date) : null,
        stock_ajoute: alVersListe(ajoute),
        notes: document.getElementById('ala-notes').value.trim() || null,
      };
      try {
        if (row) await apiUpdate(T.achats, row.id, data);
        else await apiInsert(T.achats, data);
      } catch (e) { await alAppliquerStock(alInverse(faits)); throw e; }
      toast(row ? 'Achat modifié, stock mis à jour.' : 'Réception enregistrée, stock mis à jour.');
      await reload();
    },
  });
  setTimeout(() => alRafraichirLignes(), 10);
}

async function alPayerAchat(id) {
  const a = alAchat(id);
  if (!a || !canEdit(S.commandes)) return;
  if (!await confirmBox(`Marquer comme payée la livraison de ${a.fournisseur} du ${fmtDate(a.date_achat)} (${alSept(a.total)}) ?`, 'Payer')) return;
  try {
    await apiUpdate(T.achats, a.id, { paye: true, date_paiement: today() });
    toast('Livraison payée.');
  } catch (e) { toast(errMsg(e), 'err'); }
  await reload();
}

function alSupprimerAchat(id) {
  const a = alAchat(id);
  if (!a || !canEdit(S.commandes)) return;
  const ajoute = alDepuisListe(a.stock_ajoute);
  const avecStock = Object.keys(ajoute).length;
  openModal({
    title: 'Supprimer l\'achat',
    body: `<p class="modal-text">Supprimer l'achat à ${esc(a.fournisseur)} du ${fmtDate(a.date_achat)} (${alSept(a.total)}) ? Tu pourras le rétablir depuis l'historique.</p>
      ${avecStock ? `<div class="field field-check" style="margin-top:.8rem"><label><input type="checkbox" id="als-retirer" checked> Retirer aussi du stock ce qui avait été reçu (${esc(alVersListe(ajoute).map(x => `${alQte(x.quantite)} ${x.nom}`).join(', '))})</label></div>` : ''}`,
    okLabel: 'Supprimer',
    danger: true,
    onOk: async () => {
      const retirer = !!document.getElementById('als-retirer')?.checked;
      const faits = retirer ? await alAppliquerStock(alInverse(ajoute)) : {};
      try { await apiDelete(T.achats, a.id); }
      catch (e) { if (retirer) await alAppliquerStock(alInverse(faits)); throw e; }
      toast('Achat supprimé.');
      await reload();
    },
  });
}

// ── Caisse de la boutique ───────────────────────────────────────────
// Entrées = commandes encaissées ; sorties = achats payés. Rien ne passe par le Trésor.
function alMouvements() {
  const m = [];
  D.commandes.filter(c => c.paye).forEach(c => m.push({
    date: c.date_paiement || c.date_livree || c.date_commande, libelle: `Commande — ${c.client}`,
    detail: alResume(alLignes(c)), entree: alMontantPaye(c), sortie: 0, ouvrir: `${NS}.alOuvrirCommande('${c.id}')`,
  }));
  D.achats.filter(a => a.paye).forEach(a => m.push({
    date: a.date_paiement || a.date_achat, libelle: `Achat — ${a.fournisseur}`,
    detail: alResume(alLignes(a)), entree: 0, sortie: al2(a.total),
    ouvrir: a.contrat_id && alCtr(a.contrat_id) ? `${NS}.alOuvrirContrat('${a.contrat_id}')` : `${NS}.alEditAchat('${a.id}')`,
  }));
  return m.sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
}
function alSetPeriode(v) { alCaissePeriode = v; renderActive(); }

function alRenderCaisse() {
  const edit = canEdit(S.commandes);
  const depuis = alCaissePeriode === 'semaine' ? (() => { const d = new Date(); d.setDate(d.getDate() - 6); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; })()
    : alCaissePeriode === 'mois' ? today().slice(0, 8) + '01' : '';
  const mvts = alMouvements().filter(m => !depuis || String(m.date || '') >= depuis);
  const entrees = al2(mvts.reduce((s, m) => s + m.entree, 0));
  const sorties = al2(mvts.reduce((s, m) => s + m.sortie, 0));
  const aEncaisser = D.commandes.filter(c => c.statut === AL_LIVREE && !c.paye);
  const aPayer = D.achats.filter(a => !a.paye);
  const horsContrat = D.achats.filter(a => !a.contrat_id || !alCtr(a.contrat_id));
  return `<div class="sheet">
    <div class="toolbar">
      <select id="al-periode" onchange="${NS}.alSetPeriode(this.value)" aria-label="Période">
        ${[['tout', 'Depuis le début'], ['mois', 'Ce mois-ci'], ['semaine', 'Les 7 derniers jours']].map(([k, l]) => `<option value="${k}"${k === alCaissePeriode ? ' selected' : ''}>${l}</option>`).join('')}
      </select>
      <div class="toolbar-actions">
        <button class="btn btn-ghost" onclick="exportCsv('al-caisse','caisse_${B.fichier}.csv')">Exporter</button>
      </div>
    </div>
    <div class="table-wrap"><table id="al-caisse" class="ledger">
      <thead><tr><th>Date</th><th>Opération</th><th class="num">Entrée</th><th class="num">Sortie</th></tr></thead>
      <tbody>${mvts.map(m => `<tr>
        <td>${fmtDate(m.date)}</td>
        <td><button class="link" onclick="${m.ouvrir}">${esc(m.libelle)}</button> <span class="note-inline">${esc(m.detail)}</span></td>
        <td class="num in">${m.entree ? alSept(m.entree) : ''}</td>
        <td class="num out">${m.sortie ? alSept(m.sortie) : ''}</td>
      </tr>`).join('') || emptyRow(4, 'Aucun mouvement sur cette période.')}</tbody>
      <tfoot>
        <tr class="subtotal"><td colspan="2">Totaux</td><td class="num in">${alSept(entrees)}</td><td class="num out">${alSept(sorties)}</td></tr>
        <tr class="total"><td colspan="3">Solde ${alCaissePeriode === 'tout' ? 'de la caisse' : 'de la période'}</td><td class="num">${alSeptSigne(al2(entrees - sorties))}</td></tr>
      </tfoot>
    </table></div>
  </div>
  <section class="sheet">
      <h3 class="sheet-title">À encaisser</h3>
      ${aEncaisser.length ? `<table class="ledger compact"><tbody>${aEncaisser.map(c => `<tr>
        <td><button class="link" onclick="${NS}.alOuvrirCommande('${c.id}')">${esc(c.client)}</button> <span class="note-inline">livrée le ${fmtDate(c.date_livree)}</span></td>
        <td class="num">${alSept(c.total)}</td>
        ${edit ? `<td class="actions"><button class="btn btn-small btn-ghost" onclick="${NS}.alEncaisser('${c.id}')">Encaisser</button></td>` : ''}
      </tr>`).join('')}</tbody></table>` : '<p class="muted-text">Toutes les commandes livrées sont payées.</p>'}
  </section>
  <section class="sheet">
      <h3 class="sheet-title">Achats</h3>
      ${aPayer.length ? `<p class="lead-in">À payer : <strong>${alSept(al2(aPayer.reduce((s, a) => s + num(a.total), 0)))}</strong> (${aPayer.length} livraison${aPayer.length > 1 ? 's' : ''}).</p>` : ''}
      ${horsContrat.length || aPayer.length ? `<div class="table-wrap"><table class="ledger compact">
        <thead><tr><th>Date</th><th>Fournisseur</th><th>Articles</th><th class="num">Montant</th><th>Paiement</th>${edit ? '<th class="actions"><span class="sr-only">Actions</span></th>' : ''}</tr></thead>
        <tbody>${[...new Set([...aPayer, ...horsContrat])].sort((a, b) => String(b.date_achat).localeCompare(String(a.date_achat))).map(a => alLigneAchat(a, edit, true)).join('')}</tbody>
      </table></div>
      <p class="muted-text" style="font-size:.92rem">Achats non payés et achats hors contrat. Les livraisons des contrats sont détaillées dans l'onglet Contrats fournisseurs.</p>`
      : '<p class="muted-text">Aucun achat à payer ni achat hors contrat.</p>'}
      ${edit ? `<p><button class="btn btn-ghost" onclick="${NS}.alEditAchat()">Achat hors contrat</button></p>` : ''}
  </section>`;
}

// ══════════════════════════════════════════════════════════════════════
//  SECTION « INVENTAIRE » (stock, recettes, liste des prix)
// ══════════════════════════════════════════════════════════════════════
RENDERERS[S.stock] = () => {
  const head = sectionHead(SECTIONS[S.stock].label, X.introStock);
  if (!D.ok) return head + alManquant();
  const items = D.stock;
  const bas = items.filter(alBas).length;
  const produits = items.filter(i => alType(i) !== 'Ingrédient');
  const valVente = al2(produits.reduce((s, i) => s + num(i.quantite) * num(i.prix_vente), 0));
  const valIng = al2(items.filter(i => alType(i) === 'Ingrédient').reduce((s, i) => s + num(i.quantite) * num(i.prix_achat), 0));
  const onglets = [['inventaire', 'Inventaire'], ['recettes', 'Recettes & préparation'], ['prix', 'Liste des prix']];
  const corps = alStockTab === 'recettes' ? alRenderRecettes() : alStockTab === 'prix' ? alRenderPrix() : alRenderInventaire();
  return `${head}
  <div class="summary-strip">
    <div><span>Articles référencés</span><strong>${items.length}</strong></div>
    <div${bas ? ' class="alert"' : ''}><span>Stock bas</span><strong>${bas}</strong></div>
    <div><span>${esc(X.produitsEnStock)}</span><strong>${alQte(produits.reduce((s, i) => s + num(i.quantite), 0))}</strong></div>
    <div><span>Valeur à la vente</span><strong>${alSept(valVente)}</strong></div>
    <div><span>Valeur des ingrédients</span><strong>${alSept(valIng)}</strong></div>
  </div>
  ${alOnglets(onglets, alStockTab, `${NS}.alSetStockTab`)}${corps}
  ${sectionHistory([T.stock])}`;
};
function alSetStockTab(k) { alStockTab = k; renderActive(); }

// ── Inventaire ──────────────────────────────────────────────────────
function alRenderInventaire() {
  const edit = canEdit(S.stock);
  const items = [...D.stock].sort((a, b) => AL_TYPES.indexOf(alType(a)) - AL_TYPES.indexOf(alType(b)) || alTri(a, b));
  const rows = items.map(i => `<tr data-s="${esc(norm([i.nom, i.type, i.effets, i.notes].join(' ')))}" data-type="${esc(alType(i))}" data-bas="${alBas(i) ? '1' : ''}">
      <td><strong>${esc(i.nom)}</strong>${i.effets ? ` <span class="note-inline">${esc(i.effets)}</span>` : ''}${i.recette?.ingredients?.length ? ' <span class="pill" title="Recette enregistrée">recette</span>' : ''}</td>
      <td>${esc(alType(i))}</td>
      <td class="num" data-sort="${num(i.quantite)}"><strong class="${alBas(i) ? 'al-bas' : ''}">${alQte(i.quantite)}</strong> <span class="muted-text">${esc(alUnite(i.unite, i.quantite))}</span></td>
      <td class="num" data-sort="${num(i.seuil)}">${num(i.seuil) > 0 ? alQte(i.seuil) : '<span class="muted-text">—</span>'}</td>
      <td class="num" data-sort="${num(i.prix_achat)}">${alPrix(i.prix_achat)}</td>
      <td class="num" data-sort="${num(i.prix_vente)}">${alPrix(i.prix_vente)}</td>
      <td class="center">${i.eventaire ? '✓' : '<span class="muted-text">—</span>'}</td>
      ${edit ? `<td class="actions">
        <button class="icon-btn" title="Ajuster la quantité" aria-label="Ajuster la quantité de ${esc(i.nom)}" onclick="${NS}.alAjuster('${i.id}')">±</button>
        <button class="icon-btn" title="Modifier" aria-label="Modifier" onclick="${NS}.alEditArticle('${i.id}')">✎</button>
        <button class="icon-btn danger" title="Supprimer" aria-label="Supprimer" onclick="${NS}.alSupprimerArticle('${i.id}')">✕</button>
      </td>` : ''}
    </tr>`).join('');
  const filters = `
    <select id="als-type" onchange="${NS}.alFiltrerStock()" aria-label="Type">
      <option value="">Tous les types</option>${AL_TYPES.map(t => `<option>${t}</option>`).join('')}
    </select>
    <label class="al-check"><input type="checkbox" id="als-bas" onchange="${NS}.alFiltrerStock()"> Stock bas seulement</label>`;
  return `<div class="sheet">
    ${toolbar({ section: S.stock, searchId: 'als-q', onSearch: `${NS}.alFiltrerStock()`, filters,
      addLabel: 'Ajouter un article', onAdd: `${NS}.alEditArticle()`,
      extra: `<button class="btn btn-ghost" onclick="exportCsv('als-table','stock_${B.fichier}.csv')">Exporter</button>` })}
    <div class="table-wrap"><table id="als-table" class="ledger">
      <thead><tr>${th('Article')}${th('Type')}${th('Quantité', 'num')}${th('Seuil', 'num')}${th("Prix d'achat", 'num')}${th('Prix de vente', 'num')}<th class="center">En vente</th>
        ${edit ? '<th class="actions"><span class="sr-only">Actions</span></th>' : ''}</tr></thead>
      <tbody id="als-tbody">${rows || emptyRow(8, edit ? X.stockVide : 'Aucun article en stock.')}</tbody>
    </table></div>
  </div>`;
}
function alFiltrerStock() {
  filterTable('als-tbody', 'als-q', { type: document.getElementById('als-type')?.value || '', bas: document.getElementById('als-bas')?.checked ? '1' : '' });
}

const AL_CHAMPS_ARTICLE = [
  { key: 'nom', label: 'Nom', required: true },
  { key: 'type', label: 'Type', type: 'select', options: AL_TYPES, default: AL_PRODUITS[0] },
  { key: 'unite', label: 'Unité', type: 'select', options: AL_UNITES, default: 'unité' },
  { key: 'quantite', label: 'Quantité en stock', type: 'number', float: true },
  { key: 'seuil', label: "Seuil d'alerte", type: 'number', float: true, hint: 'Stock signalé bas à ce niveau ou en dessous. 0 = pas d\'alerte.' },
  { key: 'prix_achat', label: "Prix d'achat (à l'unité)", type: 'number', float: true },
  { key: 'prix_vente', label: "Prix de vente (à l'unité)", type: 'number', float: true },
  { key: 'eventaire', label: 'Afficher dans la liste des prix', type: 'checkbox', default: true, hint: 'Il faut aussi un prix de vente pour que l\'article y apparaisse.' },
  { key: 'effets', label: `${X.effets} (visible dans la liste des prix)`, type: 'textarea', rows: 2 },
  { key: 'notes', label: 'Notes internes', type: 'textarea', rows: 2 },
];
function alEditArticle(id) {
  const row = id ? alItem(id) : null;
  openEditor({
    table: T.stock, section: S.stock, title: row ? row.nom : 'article', fields: AL_CHAMPS_ARTICLE, row,
    transform: d => {
      const doublon = D.stock.find(i => i.id !== row?.id && norm(i.nom).trim() === norm(d.nom).trim());
      if (doublon) throw new Error(`Un article « ${doublon.nom} » existe déjà dans le stock.`);
      return d;
    },
    after: reload,
  });
}
function alSupprimerArticle(id) {
  const i = alItem(id);
  if (!i) return;
  const dansRecettes = D.stock.filter(p => p.recette?.ingredients?.some(x => x.item_id === id)).map(p => p.nom);
  removeRow({ table: T.stock, section: S.stock, id,
    label: i.nom + (dansRecettes.length ? ` (utilisé dans la recette : ${dansRecettes.join(', ')})` : ''), after: reload });
}

function alAjuster(id) {
  const i = alItem(id);
  if (!i || !canEdit(S.stock)) return;
  openModal({
    title: `Ajuster le stock — ${i.nom}`,
    body: `<p class="modal-text">En stock : <strong>${alQte(i.quantite)} ${esc(alUnite(i.unite, i.quantite))}</strong></p>
      <div class="form-grid" style="margin-top:.8rem">
        <div class="field"><label for="alj-var">Ajouter (+) ou retirer (−)</label>
          <input id="alj-var" type="number" step="any" inputmode="decimal" placeholder="ex : 10 ou -3" oninput="${NS}.alApercuAjust(${num(i.quantite)})">
          <small id="alj-apercu">Nouvelle quantité : ${alQte(i.quantite)}</small></div>
      </div>`,
    okLabel: 'Appliquer',
    onOk: async () => {
      const v = num(document.getElementById('alj-var').value);
      if (!v) return modalError('Indique une quantité à ajouter ou à retirer (ex : 10 ou -3).');
      const faits = await alAppliquerStock({ [i.id]: v });
      const applique = faits[i.id] ?? 0;
      toast(`Stock de ${i.nom} : ${alQte(al2(num(i.quantite) + applique))}${applique !== al2(v) ? ' (le stock ne descend pas sous 0)' : ''}.`);
      await reload();
    },
  });
}
function alApercuAjust(actuel) {
  const v = num(document.getElementById('alj-var')?.value);
  const out = document.getElementById('alj-apercu');
  if (out) out.textContent = `Nouvelle quantité : ${alQte(Math.max(0, al2(actuel + v)))}`;
}

// ── Recettes & préparation ──────────────────────────────────────────
const alRecette = p => (p?.recette && Array.isArray(p.recette.ingredients) && p.recette.ingredients.length ? p.recette : null);
const alRendement = r => Math.max(1, num(r?.rendement) || 1);

// Coût, marge et nombre de préparations possibles avec le stock actuel
function alCalculRecette(p) {
  const r = alRecette(p);
  if (!r) return null;
  const rend = alRendement(r);
  const ings = r.ingredients.map(x => ({ ...x, it: alItem(x.item_id) }));
  const prixManquants = ings.filter(x => !x.it || !(num(x.it.prix_achat) > 0)).map(x => x.it?.nom || x.nom || '?');
  const coutPrep = al2(ings.reduce((s, x) => s + num(x.quantite) * num(x.it?.prix_achat), 0));
  const cout = al2(coutPrep / rend);
  const possibles = ings.length ? Math.min(...ings.map(x => (num(x.quantite) > 0 ? Math.floor(num(x.it?.quantite) / num(x.quantite) + 1e-9) : Infinity))) : 0;
  const limitant = ings.filter(x => num(x.quantite) > 0 && Math.floor(num(x.it?.quantite) / num(x.quantite) + 1e-9) === possibles).map(x => x.it?.nom || x.nom || '?');
  return { r, rend, ings, coutPrep, cout, prixManquants, possibles: Number.isFinite(possibles) ? possibles : 0, limitant };
}

function alRenderRecettes() {
  const edit = canEdit(S.stock);
  const produits = D.stock.filter(i => alType(i) !== 'Ingrédient').sort(alTri);
  if (!alRecSel || !alItem(alRecSel) || alType(alItem(alRecSel)) === 'Ingrédient')
    alRecSel = (produits.find(alRecette) || produits[0])?.id || null;
  const lien = p => `<li data-s="${esc(norm(p.nom))}">
    <button class="codex-link${p.id === alRecSel ? ' active' : ''}" onclick="${NS}.alOuvrirRecette('${p.id}')">
      ${esc(p.nom)}${alRecette(p) ? '' : ' <span class="ref">sans recette</span>'}
    </button></li>`;
  const index = [...AL_PRODUITS, 'Autre'].map(t => alGroupeIndex(AL_TYPES_PLURIEL[t], produits.filter(p => alType(p) === t), lien)).join('')
    || `<p class="muted-text" style="padding:.5rem">${esc(X.recettesVide)}</p>`;
  const p = alItem(alRecSel);
  return `<div class="codex">
    <aside class="codex-index">
      <input type="search" id="alr-q" class="search" placeholder="${esc(X.chercherProduit)}…" oninput="${NS}.alFiltrerIndex('alr-q')" aria-label="${esc(X.chercherProduit)}">
      <nav>${index}</nav>
    </aside>
    ${p ? alPageRecette(p, edit) : `<div class="codex-empty"><p>${esc(X.aucunProduit)}</p></div>`}
  </div>`;
}
function alOuvrirRecette(id) { alRecSel = id; alStockTab = 'recettes'; renderActive(); }

function alPageRecette(p, edit) {
  const k = alCalculRecette(p);
  const unite = esc(p.unite || 'unité');
  const entete = `<p class="codex-recueil"><span class="pill">${esc(alType(p))}</span>&nbsp;·&nbsp;En stock : <strong>${alQte(p.quantite)}</strong> ${esc(alUnite(p.unite, p.quantite))}</p>
    <h3>${esc(p.nom)}</h3>${p.effets ? `<p class="al-meta">${esc(p.effets)}</p>` : ''}`;
  if (!k) {
    return `<article class="codex-page">${entete}
      <p class="muted-text" style="margin-top:1rem">Pas encore de recette pour « ${esc(p.nom)} ».</p>
      ${edit ? `<div class="codex-actions al-actions"><button class="btn btn-primary" onclick="${NS}.alEditRecette('${p.id}')">Ajouter la recette</button></div>` : ''}
    </article>`;
  }
  const marge = num(p.prix_vente) > 0 && !k.prixManquants.length ? al2(num(p.prix_vente) - k.cout) : null;
  return `<article class="codex-page">${entete}
    <h4 class="al-sous-titre">Pour une préparation (donne ${alQte(k.rend)} ${esc(alUnite(p.unite, k.rend))})</h4>
    <div class="table-wrap"><table class="ledger ing-view">
      <thead><tr><th>Ingrédient</th><th class="num">Quantité</th><th class="num">En stock</th><th class="num">Prix d'achat</th><th class="num">Coût</th></tr></thead>
      <tbody>${k.ings.map(x => `<tr>
        <td>${esc(x.it?.nom || x.nom || '?')}${x.it ? '' : ' <span class="note-inline">retiré du stock</span>'}</td>
        <td class="num">${alQte(x.quantite)}</td>
        <td class="num"><span class="${num(x.it?.quantite) < num(x.quantite) ? 'al-bas' : ''}">${alQte(x.it?.quantite)}</span></td>
        <td class="num">${alPrix(x.it?.prix_achat)}</td>
        <td class="num">${alSept(al2(num(x.quantite) * num(x.it?.prix_achat)))}</td></tr>`).join('')}</tbody>
      <tfoot><tr class="total"><td colspan="4">Coût d'une préparation</td><td class="num">${alSept(k.coutPrep)}</td></tr></tfoot>
    </table></div>
    <dl class="al-figures">
      <div><dt>Coût de revient</dt><dd>${alSept(k.cout)} <small>/ ${unite}</small>${k.prixManquants.length ? `<small class="al-bas"> incomplet : prix d'achat manquant pour ${esc(k.prixManquants.join(', '))}</small>` : ''}</dd></div>
      <div><dt>Prix de vente</dt><dd>${num(p.prix_vente) > 0 ? `${alSept(p.prix_vente)} <small>/ ${unite}</small>` : '<span class="muted-text">non fixé</span>'}</dd></div>
      <div><dt>Marge</dt><dd${marge !== null && marge < 0 ? ' class="out"' : ''}>${marge === null ? '<span class="muted-text">—</span>' : `${alSeptSigne(marge)} <small>/ ${unite}${k.cout > 0 ? ` (${Math.round(marge / k.cout * 100)} %)` : ''}</small>`}</dd></div>
      <div><dt>Préparations possibles</dt><dd${k.possibles ? '' : ' class="out"'}>${k.possibles}${k.limitant.length && k.possibles < 1000 ? ` <small>limité par ${esc(k.limitant.join(', '))}</small>` : ''}</dd></div>
    </dl>
    ${edit ? `<div class="codex-actions al-actions">
      <button class="btn btn-primary" onclick="${NS}.alPreparer('${p.id}')">Préparer…</button>
      <button class="btn btn-ghost" onclick="${NS}.alEditRecette('${p.id}')">Modifier la recette</button>
    </div>` : ''}
  </article>`;
}

function alEditRecette(id) {
  const p = alItem(id);
  if (!p || !canEdit(S.stock)) return;
  const r = alRecette(p);
  _alMode = 'recette';
  _alLignes = r ? alClone(r.ingredients) : [{ item_id: null, nom: '', quantite: 1 }];
  openModal({
    title: `Recette — ${p.nom}`,
    wide: true,
    body: `<div class="form-grid">
      <div class="field"><label for="alr-rend">Une préparation donne</label>
        <input id="alr-rend" type="number" min="1" step="any" inputmode="decimal" value="${r ? alRendement(r) : 1}">
        <small>Nombre de ${esc(alUnite(p.unite, 2))} de ${esc(p.nom)} obtenues par préparation</small></div>
    </div>
    <h4 class="al-sous-titre">Ingrédients pour une préparation</h4>
    ${alEditeurLignes()}
    <p class="muted-text" style="font-size:.92rem;margin-top:.6rem">Les ingrédients doivent exister dans l'inventaire. Retire toutes les lignes pour supprimer la recette.</p>`,
    okLabel: 'Enregistrer la recette',
    onOk: async () => {
      const { lignes, erreur } = alLignesPropres();
      if (erreur) return modalError(erreur);
      if (lignes.some(l => !l.item_id)) return modalError('Choisis chaque ingrédient dans la liste du stock.');
      const rend = num(document.getElementById('alr-rend').value);
      if (lignes.length && !(rend > 0)) return modalError('Indique combien une préparation en donne.');
      const recette = lignes.length ? { rendement: al2(rend), ingredients: lignes.map(l => ({ item_id: l.item_id, nom: l.nom, quantite: l.quantite })) } : null;
      await apiUpdate(T.stock, p.id, { recette });
      toast(recette ? 'Recette enregistrée.' : 'Recette supprimée.');
      alRecSel = p.id;
      await reload();
    },
  });
  setTimeout(() => alRafraichirLignes(p.id), 10);
}

// Préparer : retire les ingrédients, ajoute les produits obtenus
function alPreparer(id) {
  const p = alItem(id);
  const k = alCalculRecette(p);
  if (!p || !k || !canEdit(S.stock)) return;
  openModal({
    title: `Préparer — ${p.nom}`,
    body: `<div class="form-grid">
      <div class="field"><label for="alp-n">Nombre de préparations</label>
        <input id="alp-n" type="number" min="1" step="1" inputmode="numeric" value="1" oninput="${NS}.alApercuPreparation('${p.id}')">
        <small>Possible avec le stock actuel : ${k.possibles}</small></div>
    </div>
    <div id="alp-apercu" style="margin-top:.8rem"></div>`,
    okLabel: 'Préparer',
    onOk: async () => {
      const n = Math.round(num(document.getElementById('alp-n').value));
      if (!(n >= 1)) return modalError('Indique un nombre de préparations (1 ou plus).');
      const k2 = alCalculRecette(alItem(id));
      const besoins = {};
      k2.ings.forEach(x => { if (x.item_id) besoins[x.item_id] = al2((besoins[x.item_id] || 0) + num(x.quantite) * n); });
      const manques = Object.entries(besoins).filter(([iid, q]) => num(alItem(iid)?.quantite) < q)
        .map(([iid, q]) => `${alItem(iid)?.nom || '?'} (il en manque ${alQte(al2(q - num(alItem(iid)?.quantite)))})`);
      if (manques.length) return modalError(`Stock insuffisant : ${manques.join(', ')}.`);
      const deltas = alInverse(besoins);
      deltas[p.id] = al2((deltas[p.id] || 0) + k2.rend * n);
      await alAppliquerStock(deltas);
      const obtenu = al2(k2.rend * n);
      toast(`${p.nom} : +${alQte(obtenu)} ${alUnite(p.unite, obtenu)} en stock.`);
      await reload();
    },
  });
  setTimeout(() => alApercuPreparation(id), 10);
}
function alApercuPreparation(id) {
  const out = document.getElementById('alp-apercu');
  const p = alItem(id), k = alCalculRecette(p);
  if (!out || !k) return;
  const n = Math.max(0, Math.round(num(document.getElementById('alp-n')?.value)));
  out.innerHTML = `<table class="ledger compact">
    <thead><tr><th>Ingrédient utilisé</th><th class="num">Quantité</th><th class="num">En stock</th></tr></thead>
    <tbody>${k.ings.map(x => { const q = al2(num(x.quantite) * n); return `<tr><td>${esc(x.it?.nom || x.nom || '?')}</td><td class="num">−${alQte(q)}</td>
      <td class="num"><span class="${num(x.it?.quantite) < q ? 'al-bas' : ''}">${alQte(x.it?.quantite)}</span></td></tr>`; }).join('')}</tbody>
    <tfoot><tr class="total"><td>Résultat : ${esc(p.nom)}</td><td class="num">+${alQte(al2(k.rend * n))}</td><td class="num">coût ${alSept(al2(k.coutPrep * n))}</td></tr></tfoot>
  </table>`;
}

// ── Liste des prix ──────────────────────────────────────────────────
const alArticlesEnVente = () => D.stock.filter(i => i.eventaire && num(i.prix_vente) > 0);
function alPrixUnite(i, mot = 'sept.') {
  const p = num(i.prix_vente).toLocaleString('fr-FR', { maximumFractionDigits: 2 });
  return `${p} ${mot}${i.unite && i.unite !== 'unité' ? ` / ${i.unite}` : ''}`;
}

function alRenderPrix() {
  const items = alArticlesEnVente();
  if (!items.length) {
    return `<div class="sheet"><p class="muted-text">La liste des prix est vide. Dans l'inventaire, donne un prix de vente aux articles et coche « Afficher dans la liste des prix ».</p></div>`;
  }
  const groupes = [...AL_PRODUITS, 'Ingrédient', 'Autre'].map(t => {
    const l = items.filter(i => alType(i) === t).sort(alTri);
    return l.length ? `<h3 class="sheet-title al-ev-titre">${AL_TYPES_PLURIEL[t]}</h3>
      <div class="table-wrap"><table class="ledger">
        <tbody>${l.map(i => `<tr>
          <td><strong>${esc(i.nom)}</strong>${i.effets ? ` <span class="note-inline">${esc(i.effets)}</span>` : ''}</td>
          <td class="num" style="white-space:nowrap">${esc(alPrixUnite(i))}</td>
          <td class="center" style="width:8.5rem">${num(i.quantite) > 0 ? '<span class="pill pill-actif">En stock</span>' : '<span class="pill">Sur commande</span>'}</td>
        </tr>`).join('')}</tbody>
      </table></div>` : '';
  }).join('');
  return `<div class="sheet">
    <div class="toolbar">
      <p class="muted-text" style="margin:0">La liste des prix publique : ${items.length} article${items.length > 1 ? 's' : ''}.</p>
      <div class="toolbar-actions"><button class="btn btn-primary" onclick="${NS}.alCopierPrix()">Copier pour Discord</button></div>
    </div>
    ${groupes}
  </div>`;
}

function alTextePrix() {
  const items = alArticlesEnVente();
  const blocs = [...AL_PRODUITS, 'Ingrédient', 'Autre'].map(t => {
    const l = items.filter(i => alType(i) === t).sort(alTri);
    if (!l.length) return '';
    return `__**${AL_TYPES_PLURIEL[t]}**__\n` + l.map(i => {
      const eff = String(i.effets || '').replace(/\s+/g, ' ').trim();
      return `- **${i.nom}** : ${alPrixUnite(i, 'septims')}${eff ? ` — *${eff}*` : ''}${num(i.quantite) > 0 ? '' : ' (sur commande)'}`;
    }).join('\n');
  }).filter(Boolean);
  return `# ${X.titreDiscord}\n*Liste des prix*\n\n${blocs.join('\n\n')}`;
}

function alCopierPrix() {
  const txt = alTextePrix();
  const long = txt.length > 2000;
  openModal({
    title: 'Liste des prix pour Discord',
    wide: true,
    body: `<div class="field full"><label for="alev-txt">Texte à coller sur Discord</label>
      <textarea id="alev-txt" rows="14" readonly>${esc(txt)}</textarea>
      <small${long ? ' class="al-bas"' : ''}>${txt.length.toLocaleString('fr-FR')} caractères${long ? ' : au-delà de 2 000, Discord demandera de l\'envoyer en plusieurs messages (ou en fichier).' : ''}</small></div>`,
    okLabel: 'Copier',
    onOk: async () => {
      const ta = document.getElementById('alev-txt');
      try {
        await navigator.clipboard.writeText(txt);
        toast('Liste des prix copiée : colle-la sur Discord.');
        return true;
      } catch (_) {
        ta.focus(); ta.select();
        return modalError('Copie automatique impossible ici : le texte est sélectionné, fais Ctrl+C.');
      }
    },
  });
}

// Fonctions appelées par les boutons de la page
return {
  alAjouterLigne, alAjuster, alAnnulerEncaissement, alAnnulerLivraison, alApercuAjust, alApercuPreparation, alChoixArticle,
  alCopierPrix, alEditAchat, alEditArticle, alEditCommande, alEditContrat, alEditRecette, alEncaisser, alFiltrerIndex,
  alFiltrerStock, alLivrer, alMajTotal, alOuvrirCommande, alOuvrirContrat, alOuvrirRecette, alPayerAchat, alPreparer,
  alRetirerLigne, alSetPeriode, alSetStockTab, alSetTab, alStatutCommande, alSupprimerAchat, alSupprimerArticle,
  alSupprimerCommande, alSupprimerContrat, alTextePrix, alCalculRecette,
};
}
