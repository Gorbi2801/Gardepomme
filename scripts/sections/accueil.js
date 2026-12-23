// ══════════════════════════════════════════════════════════════════════
//  TABLEAU DE BORD — folio I du registre
// ══════════════════════════════════════════════════════════════════════

// Billet glissé dans le registre : un rappel, un lien vers la section, un coup de tampon
function billetAccueil(texte, section, lien, tampon) {
  return `<li class="billet">
    <svg class="billet-orne" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2l4 10-4 10-4-10z" fill="#9A2A22"/><circle cx="12" cy="12" r="1.8" fill="#FAF5E8"/></svg>
    <p>${texte} <button class="link" onclick="go('${section}')">${lien}</button></p>
    <span class="tampon">${tampon}</span>
  </li>`;
}

RENDERERS.accueil = () => {
  const solde = soldeTresor();

  // Période en cours (depuis la dernière clôture manuelle)
  const fromPer = periodeDebutCourante();
  const recent  = fromPer ? DB.operations.filter(o => o.date_op >= fromPer) : DB.operations;
  const rec = recent.filter(o => o.sens === 'Recette').reduce((s, o) => s + num(o.montant), 0);
  const dep = recent.filter(o => o.sens === 'Dépense').reduce((s, o) => s + num(o.montant), 0);

  const agrActifs = (DB.agrements || []).filter(a => a.actif);
  const enPoste  = DB.membres.filter(m => m.statut !== 'Congédié' && estEmploye(m)).length;
  const ouverts  = DB.commerces.filter(c => c.statut === 'Ouvert').length;

  const alerts = [];
  if (solde < 0) alerts.push(billetAccueil('Le trésor est en négatif.', 'finances', 'Ouvrir le Trésor', 'Déficit'));
  const nonPayes = agrActifs.filter(a => !isAgrPaye(a.id)).length;
  if (nonPayes) alerts.push(billetAccueil(
    nonPayes > 1 ? `${nonPayes} Agréments actifs n'ont pas encore été payés cette semaine.` : "Un Agrément actif n'a pas encore été payé cette semaine.",
    'impots', 'Ouvrir les Impôts', 'À payer'));

  // Dernières opérations : recettes et dépenses chacune dans sa colonne
  const montant = v => num(v).toLocaleString('fr-FR');
  const last = DB.operations.slice(0, 6).map(o => {
    const entree = o.sens === 'Recette';
    return `<tr>
      <td class="date">${fmtDate(o.date_op)}</td>
      <td class="lib">${esc(o.libelle)}</td>
      <td class="num col-in ${entree ? 'in' : 'vide'}">${entree ? montant(o.montant) : ''}</td>
      <td class="num col-out ${entree ? 'vide' : 'out'}">${entree ? '' : montant(o.montant)}</td>
    </tr>`;
  }).join('');

  return `<section class="titre-folio">
    <div>
      <h2>Baronnie de Gardepomme</h2>
      <p>Vassale du Comté de Bruma. Registres tenus au nom du Baron.</p>
    </div>
    <div class="scelle">
      <p>Scellé par<br><span>Haldor Blancerf</span><br>Baron de Gardepomme</p>
      <img src="assets/blancerf_sceau_mini.png" alt="Sceau de la maison Blancerf" width="112" height="112">
    </div>
  </section>

  ${alerts.length ? `<ul class="alerts">${alerts.join('')}</ul>` : ''}

  <div class="dash">
    <section>
      <h3 class="sheet-title">La baronnie en chiffres</h3>
      <dl class="pointilles">
        <div><dt><button class="link" onclick="go('effectifs')">Employés en poste</button></dt><dd>${enPoste}</dd></div>
        <div><dt><button class="link" onclick="go('commerces')">Commerces ouverts</button></dt><dd>${ouverts}</dd></div>
        <div><dt><button class="link" onclick="go('codex')">Textes au codex</button></dt><dd>${DB.lois.length}</dd></div>
      </dl>
    </section>
    <section>
      <h3 class="sheet-title">Période en cours</h3>
      <p class="dash-sous">${fromPer ? `Ouverte le ${fmtDate(fromPer)}` : 'Depuis l’ouverture du registre'}</p>
      <div class="periode">
        <div class="in"><span>Recettes</span><strong>${septims(rec)}</strong></div>
        <div class="out"><span>Dépenses</span><strong>${septims(dep)}</strong></div>
      </div>
    </section>
  </div>

  <section>
    <h3 class="sheet-title">Dernières opérations</h3>
    ${last ? `<div class="table-wrap"><table class="ledger registre">
        <thead><tr><th scope="col" class="date">Date</th><th scope="col">Libellé</th><th scope="col" class="num col-in">Recettes</th><th scope="col" class="num col-out">Dépenses</th></tr></thead>
        <tbody>${last}</tbody>
      </table></div>
      <p class="registre-suite"><button class="link" onclick="go('finances')">Voir tout le registre du Trésor</button></p>`
      : '<p class="muted-text">Aucune opération inscrite pour le moment.</p>'}
  </section>`;
};
