// ══════════════════════════════════════════════════════════════════════
//  TRÉSOR
//  Vue par défaut : depuis la dernière clôture manuelle.
//  Clôture : génère un .txt + archive dans gp_semaines.
// ══════════════════════════════════════════════════════════════════════
const OP_CATEGORIES_MANUEL = ['Vente', 'Achat', 'Amende'];
const OP_CATEGORIES_TOUTES = ['Vente', 'Achat', 'Amende', 'Salaires', 'Impôts', 'Taxes'];

const OP_FIELDS = [
  { key: 'date_op', label: 'Date', type: 'date', required: true, default: today() },
  { key: 'categorie', label: 'Catégorie', type: 'select', options: OP_CATEGORIES_MANUEL },
  { key: 'montant', label: 'Montant (septims)', type: 'number', required: true },
  { key: 'libelle', label: 'Libellé', required: true, full: true },
  { key: 'details', label: 'Détails', type: 'textarea', rows: 2 },
];

// Déduit le sens depuis la catégorie
function sensFromCategorie(cat) {
  if (cat === 'Vente') return 'Recette';
  if (cat === 'Achat') return 'Dépense';
  return null; // Amende : déterminé par l'utilisateur via le libellé, on demande
}

function signed(o) { return o.sens === 'Recette' ? num(o.montant) : -num(o.montant); }
function soldeTresor() { return DB.operations.reduce((s, o) => s + signed(o), 0); }
// Solde à la fin d'une date précise (pour reconstruire les archives)
function soldeTresorAt(dateFin) {
  return (DB.operations || []).filter(o => o.date_op <= dateFin).reduce((s, o) => s + signed(o), 0);
}
// Convertit une clé ISO semaine ("2026-W43") en plage monday/sunday
function isoWeekRange(wk) {
  const [yearStr, weekStr] = wk.split('-W');
  const year = Number(yearStr), week = Number(weekStr);
  const jan4   = new Date(year, 0, 4);
  const isoDay = jan4.getDay() || 7; // 1=lun … 7=dim
  const monday = new Date(year, 0, 4 - (isoDay - 1) + (week - 1) * 7);
  monday.setHours(0, 0, 0, 0);
  const sunday = new Date(monday);
  sunday.setDate(monday.getDate() + 6);
  return { monday, sunday };
}

// ── Clôture automatique des semaines passées ─────────────────────────
async function autoClosePastWeeks() {
  if (typeof canEdit !== 'function' || !canEdit('finances')) return 0;
  const { monday: curMon } = weekRange();
  const curKey     = isoWeek(curMon);
  const closedKeys = new Set((DB.semaines || []).map(s => s.semaine));
  const weekSet = new Set();
  for (const op of DB.operations || []) {
    if (!op.date_op) continue;
    const wk = isoWeek(new Date(op.date_op));
    if (wk < curKey) weekSet.add(wk);
  }
  const toClose = [...weekSet].filter(wk => !closedKeys.has(wk)).sort();
  if (!toClose.length) return 0;
  let count = 0;
  for (const wk of toClose) {
    try {
      const { monday, sunday } = isoWeekRange(wk);
      const from    = toLocalDateStr(monday);
      const to      = toLocalDateStr(sunday);
      const ops     = (DB.operations || []).filter(o => o.date_op >= from && o.date_op <= to);
      const solde   = soldeTresorAt(to);
      const weekNum = Number(wk.split('-W')[1]);
      const label   = `Semaine ${weekNum} — ${fmtDateShort(monday)} au ${fmtDateShort(sunday)} ${sunday.getFullYear()}`;
      const { txt, rec, dep, res } = genTxt(ops, label, from, to);
      await apiInsert('gp_semaines', {
        semaine: wk, label, date_debut: from, date_fin: to,
        recettes: rec, depenses: dep, resultat: res,
        solde_fin: solde, contenu_txt: txt,
        closed_at: new Date().toISOString(),
      });
      count++;
    } catch (e) {
      console.warn('[Gardepomme] Auto-clôture échouée pour', wk, e);
    }
  }
  return count;
}

let finPeriode = 'semaine';  // défaut : semaine courante
let finTab = 'registre';     // registre | archives
let archSortKey = 'periode'; // tri des archives : periode | recettes | depenses | resultat | cloture
let archSortDir = 'desc';    // par défaut : période la plus récente en premier
const archOpen = new Set();  // ids (texte) des périodes dépliées : l'état survit au tri et aux enregistrements

// ── Calcul de la semaine courante (lundi–dimanche) ──────────────────
function weekRange(date) {
  const d = date ? new Date(date) : new Date();
  const day = d.getDay(); // 0=dim
  const diff = day === 0 ? -6 : 1 - day;
  const monday = new Date(d);
  monday.setDate(d.getDate() + diff);
  monday.setHours(0, 0, 0, 0);
  const sunday = new Date(monday);
  sunday.setDate(monday.getDate() + 6);
  return { monday, sunday };
}
function isoWeek(d) {
  const utc = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  utc.setUTCDate(utc.getUTCDate() + 4 - (utc.getUTCDay() || 7));
  const y = new Date(Date.UTC(utc.getUTCFullYear(), 0, 1));
  return `${utc.getUTCFullYear()}-W${String(Math.ceil(((utc - y) / 86400000 + 1) / 7)).padStart(2, '0')}`;
}
function fmtDateShort(d) {
  return d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
}
function currentWeekLabel() {
  const from = periodeDebutCourante();
  if (!from) return 'Depuis le début';
  return `Depuis le ${fmtDateShort(new Date(from + 'T12:00:00'))}`;
}
function isSunday() { return new Date().getDay() === 0; }
// Début de la période courante = lendemain de la dernière CLÔTURE MANUELLE.
// Les clôtures manuelles ont le format "YYYY-MM-DD_YYYY-MM-DD" dans le champ semaine.
// S'il n'y a aucune clôture manuelle, retourne null (affichage de tout).
function periodeDebutCourante() {
  if (!DB.semaines?.length) return null;
  const manuelles = DB.semaines.filter(s => s.semaine?.includes('_'));
  if (!manuelles.length) return null;
  const lastFin = manuelles.reduce((max, s) => {
    const fin = s.semaine.split('_')[1] || '';
    return fin > max ? fin : max;
  }, '');
  if (!lastFin) return null;
  const d = new Date(lastFin + 'T12:00:00');
  d.setDate(d.getDate() + 1);
  return toLocalDateStr(d);
}
function toLocalDateStr(d) {
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
}

function opsPeriode() {
  if (finPeriode === 'tout') return DB.operations;
  if (finPeriode === 'semaine') {
    const from = periodeDebutCourante();
    return from ? DB.operations.filter(o => o.date_op >= from) : DB.operations;
  }
  const d = new Date();
  let from;
  if (finPeriode === '7j')  { d.setDate(d.getDate() - 7); from = d.toISOString().slice(0, 10); }
  else if (finPeriode === '30j') { d.setDate(d.getDate() - 30); from = d.toISOString().slice(0, 10); }
  else from = today().slice(0, 8) + '01';
  return DB.operations.filter(o => o.date_op >= from);
}

RENDERERS.finances = () => {
  const solde = soldeTresor();

  // Résumé : période en cours (depuis la dernière clôture manuelle)
  const fromPer = periodeDebutCourante();
  const opsP    = fromPer ? DB.operations.filter(o => o.date_op >= fromPer) : DB.operations;
  const rec7    = opsP.filter(o => o.sens === 'Recette').reduce((s, o) => s + num(o.montant), 0);
  const dep7    = opsP.filter(o => o.sens === 'Dépense').reduce((s, o) => s + num(o.montant), 0);

  const peutVoirArchives = canEdit('finances') && currentAuthor() === 'Haldor';

  return `${sectionHead('Trésor de la baronnie', 'Les recettes et dépenses. Vue par défaut : depuis la dernière clôture manuelle.')}
  <div class="summary-strip">
    <div><span>Recettes, période en cours</span><strong class="in">${septims(rec7)}</strong></div>
    <div><span>Dépenses, période en cours</span><strong class="out">${septims(dep7)}</strong></div>
    <div><span>Résultat, période en cours</span><strong class="${rec7-dep7 >= 0 ? 'in' : 'out'}">${septimsSigned(rec7 - dep7)}</strong></div>
  </div>
  ${peutVoirArchives ? `<div class="tabs" role="tablist">
    <button role="tab" aria-selected="${finTab === 'registre'}" class="tab${finTab === 'registre' ? ' active' : ''}" onclick="finSetTab('registre')">Registre</button>
    <button role="tab" aria-selected="${finTab === 'archives'}" class="tab${finTab === 'archives' ? ' active' : ''}" onclick="finSetTab('archives')">Archives hebdomadaires</button>
  </div>` : ''}
  ${peutVoirArchives && finTab === 'archives' ? renderArchives() : renderRegistre()}`;
};

// Détails d'une opération (registre ET dépliant des archives) : les retours à la ligne saisis
// dans le formulaire sont conservés à l'affichage. `pre-line` garde les sauts de ligne et
// replie les espaces ; le texte reste échappé (pas de HTML interprété).
function detailsHtml(txt) {
  const t = String(txt ?? '').replace(/\r\n?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  return t ? `<span class="note-inline" style="white-space:pre-line">${esc(t)}</span>` : '';
}

function renderRegistre() {
  const edit = canEdit('finances');
  const ops  = opsPeriode();
  const rec  = ops.filter(o => o.sens === 'Recette').reduce((s, o) => s + num(o.montant), 0);
  const dep  = ops.filter(o => o.sens === 'Dépense').reduce((s, o) => s + num(o.montant), 0);

  const periodes = [
    ['semaine', 'Période en cours'],
    ['tout', 'Depuis le début'],
    ['7j', '7 derniers jours'],
    ['30j', '30 derniers jours'],
    ['mois', 'Ce mois-ci'],
  ];
  const filters = `
    <select id="op-per" onchange="finSetPeriode(this.value)" aria-label="Période">
      ${periodes.map(([k, l]) => `<option value="${k}"${k === finPeriode ? ' selected' : ''}>${l}</option>`).join('')}
    </select>
    <select id="op-sens" onchange="filterOps()" aria-label="Sens">
      <option value="">Recettes et dépenses</option><option>Recette</option><option>Dépense</option>
    </select>
    <select id="op-cat" onchange="filterOps()" aria-label="Catégorie">
      <option value="">Toutes catégories</option>
      ${OP_CATEGORIES_TOUTES.map(c => `<option>${esc(c)}</option>`).join('')}
    </select>`;

  const rows = ops.map(o => `
    <tr data-s="${esc(norm([o.libelle, o.categorie, o.details, o.auteur].join(' ')))}"
        data-sens="${esc(o.sens)}" data-cat="${esc(o.categorie)}">
      <td data-sort="${esc(o.date_op)}">${fmtDate(o.date_op)}</td>
      <td><strong>${esc(o.libelle)}</strong>${detailsHtml(o.details)}</td>
      <td><span class="pill">${esc(o.categorie)}</span></td>
      <td class="muted-text">${esc(o.auteur || '—')}</td>
      <td class="num in" data-sort="${o.sens === 'Recette' ? num(o.montant) : ''}">${o.sens === 'Recette' ? septims(o.montant) : ''}</td>
      <td class="num out" data-sort="${o.sens === 'Dépense' ? num(o.montant) : ''}">${o.sens === 'Dépense' ? septims(o.montant) : ''}</td>
      ${rowActions('finances', `editOp('${o.id}')`, `delOp('${o.id}')`)}
    </tr>`).join('');

  const clotureBtn = edit && finPeriode === 'semaine' && ops.length > 0
    ? `<button class="btn btn-primary" onclick="cloturerSemaine()">Clôturer la semaine</button>`
    : '';

  const weekLabel = finPeriode === 'semaine' ? `<p class="muted-text" style="margin-bottom:.6rem;font-size:.9rem">${currentWeekLabel()}</p>` : '';

  return `<div class="sheet">
    ${weekLabel}
    ${toolbar({ section: 'finances', searchId: 'op-q', onSearch: 'filterOps()', filters,
      addLabel: 'Inscrire une opération', onAdd: 'editOp()',
      extra: `<button class="btn btn-ghost" onclick="exportTxt()">Exporter .txt</button>${clotureBtn}` })}
    <div class="table-wrap"><table id="op-table" class="ledger">
      <thead><tr>
        ${th('Date')}${th('Libellé')}${th('Catégorie')}${th('Saisi par')}
        ${th('Recette','num')}${th('Dépense','num')}
        ${canEdit('finances') ? '<th class="actions"><span class="sr-only">Actions</span></th>' : ''}
      </tr></thead>
      <tbody id="op-tbody">${rows || emptyRow(7, 'Aucune opération sur cette période.')}</tbody>
      <tfoot>
        <tr class="subtotal"><td colspan="4">Totaux de la période</td>
          <td class="num in">${septims(rec)}</td><td class="num out">${septims(dep)}</td>
          ${canEdit('finances') ? '<td></td>' : ''}
        </tr>
        <tr class="total"><td colspan="4">Résultat</td>
          <td class="num${rec-dep < 0 ? ' out' : ' in'}" colspan="2">${septimsSigned(rec - dep)}</td>
          ${canEdit('finances') ? '<td></td>' : ''}
        </tr>
      </tfoot>
    </table></div>
  </div>
  ${sectionHistory(['gp_operations'])}`;
}

// ── Archives : tri ───────────────────────────────────────────────────
// Défaut : date de fin, la plus récente en premier. On ne trie PAS sur la clé
// (les clés ISO "2026-W47" passeraient devant "2026-12-01_2026-12-06"), et on
// n'utilise pas sortBy() d'ui.js : il déplacerait les lignes sans leur détail.
const ARCH_SORTS = {
  periode:  s => String(s.date_fin || s.date_debut || ''),
  recettes: s => num(s.recettes),
  depenses: s => num(s.depenses),
  resultat: s => num(s.resultat),
  cloture:  s => Date.parse(s.closed_at) || 0,
};
function archSorted() {
  const get = ARCH_SORTS[archSortKey] || ARCH_SORTS.periode;
  const dir = archSortDir === 'asc' ? 1 : -1;
  return (DB.semaines || []).slice().sort((a, b) => {
    const va = get(a), vb = get(b);
    const r = typeof va === 'number' ? va - vb : va.localeCompare(vb);
    return r * dir                                                   // 1) colonne choisie
      || String(b.date_fin || '').localeCompare(String(a.date_fin || ''))  // 2) égalité : plus récent d'abord
      || (Date.parse(b.closed_at) || 0) - (Date.parse(a.closed_at) || 0);
  });
}
function archSort(key) {
  if (archSortKey === key) archSortDir = archSortDir === 'asc' ? 'desc' : 'asc';
  else { archSortKey = key; archSortDir = 'asc'; }
  renderActive();
}
// Déplie / replie le détail d'une période (et s'en souvient pour les prochains affichages)
function archToggle(id) {
  const r = document.getElementById('arch-ops-' + id);
  if (!r) return;
  const ouvrir = r.style.display !== 'table-row';
  r.style.display = ouvrir ? 'table-row' : 'none';
  if (ouvrir) archOpen.add(String(id)); else archOpen.delete(String(id));
}
function archTh(label, key, cls = '') {
  const on = archSortKey === key;
  return `<th class="${cls}"${on ? ` data-dir="${archSortDir}" aria-sort="${archSortDir === 'asc' ? 'ascending' : 'descending'}"` : ''}>`
    + `<button class="th-sort" onclick="archSort('${key}')">${esc(label)}</button></th>`;
}

function renderArchives() {
  const edit = canEdit('finances');
  const head = `<thead><tr>${archTh('Période', 'periode')}${archTh('Recettes', 'recettes', 'num')}${archTh('Dépenses', 'depenses', 'num')}`
    + `${archTh('Résultat', 'resultat', 'num')}${archTh('Clôturée le', 'cloture')}<th class="actions">Fichier</th></tr></thead>`;
  const sem = archSorted();
  if (!sem.length) return `<div class="sheet"><div class="table-wrap"><table class="ledger">
    ${head}
    <tbody>${emptyRow(6, 'Aucune période clôturée pour le moment.')}</tbody>
  </table></div></div>`;

  const rows = sem.map(s => {
    const opsArch = (DB.operations || [])
      .filter(o => o.date_op >= s.date_debut && o.date_op <= s.date_fin)
      .sort((a, b) => a.date_op.localeCompare(b.date_op));
    const sid = String(s.id);
    const detailId = `arch-ops-${sid}`;
    // data-s / data-sort : nécessaires au tri par en-tête (sortBy, ui.js)
    const opsRows = opsArch.map(o => `
      <tr data-s="${esc(norm([o.libelle, o.categorie, o.details, o.auteur].join(' ')))}">
        <td data-sort="${esc(o.date_op)}">${fmtDate(o.date_op)}</td>
        <td><strong>${esc(o.libelle)}</strong>${detailsHtml(o.details)}</td>
        <td><span class="pill">${esc(o.categorie)}</span></td>
        <td class="muted-text">${esc(o.auteur || '—')}</td>
        <td class="num in" data-sort="${o.sens === 'Recette' ? num(o.montant) : ''}">${o.sens === 'Recette' ? septims(o.montant) : ''}</td>
        <td class="num out" data-sort="${o.sens === 'Dépense' ? num(o.montant) : ''}">${o.sens === 'Dépense' ? septims(o.montant) : ''}</td>
        ${edit ? `<td class="actions"><button class="icon-btn" title="Modifier cette opération" aria-label="Modifier cette opération" onclick="editOp('${o.id}')">✎</button></td>` : ''}
      </tr>`).join('');
    return `
    <tr style="cursor:pointer" onclick="archToggle('${sid}')">
      <td><strong>${esc(s.label)}</strong><span class="muted-text" style="font-size:.8em;margin-left:.5rem">▸ ${opsArch.length} opération${opsArch.length !== 1 ? 's' : ''}</span></td>
      <td class="num in">${septims(s.recettes)}</td>
      <td class="num out">${septims(s.depenses)}</td>
      <td class="num ${num(s.resultat) >= 0 ? 'in' : 'out'}">${septimsSigned(s.resultat)}</td>
      <td class="muted-text">${fmtDate(s.closed_at)}</td>
      <td class="actions">
        <button class="btn btn-small btn-ghost" onclick="event.stopPropagation();openTableau('${s.id}')">Voir le tableau</button>
        <button class="btn btn-small btn-ghost" onclick="event.stopPropagation();dlArchive('${s.id}')">Télécharger .txt</button>
      </td>
    </tr>
    <tr id="${detailId}" style="display:${archOpen.has(sid) ? 'table-row' : 'none'}">
      <td colspan="6" style="padding:0">
        ${opsArch.length
          ? `<table class="ledger" style="margin:0;border-top:none;border-radius:0">
              <thead><tr>${th('Date')}${th('Libellé')}${th('Catégorie')}${th('Saisi par')}${th('Recette','num')}${th('Dépense','num')}${edit ? '<th class="actions"><span class="sr-only">Actions</span></th>' : ''}</tr></thead>
              <tbody>${opsRows}</tbody>
            </table>`
          : `<p class="muted-text" style="padding:.8rem 1.2rem;margin:0">Aucune opération enregistrée sur cette période.</p>`}
      </td>
    </tr>`;
  }).join('');

  return `<div class="sheet">
    <div class="table-wrap"><table class="ledger">
      ${head}
      <tbody>${rows}</tbody>
    </table></div>
  </div>`;
}

// ── Clôture ──────────────────────────────────────────────────────────
function genTxt(ops, label, dateDebut, dateFin) {
  const sep  = '═'.repeat(60);
  const line = '─'.repeat(60);
  const pad  = (s, n) => String(s).padEnd(n);
  const padR = (s, n) => String(s).padStart(n);

  const recOps = ops.filter(o => o.sens === 'Recette');
  const depOps = ops.filter(o => o.sens === 'Dépense');
  const rec = recOps.reduce((s, o) => s + num(o.montant), 0);
  const dep = depOps.reduce((s, o) => s + num(o.montant), 0);

  const ligneOp = o => {
    const d = o.date_op
      ? `${o.date_op.slice(8, 10)}/${o.date_op.slice(5, 7)}`
      : '     ';
    const montant = padR(num(o.montant).toLocaleString('fr-FR') + ' sept.', 13);
    let l = `  ${d}  ${pad(o.libelle.slice(0, 27), 27)}  ${pad(o.categorie || '', 8)} ${montant}`;
    // Détails : chaque ligne réindentée ; auteur en dernière ligne
    const detailLines = o.details
      ? o.details.split('\n').map(s => s.trim()).filter(Boolean)
      : [];
    if (o.auteur) detailLines.push(`par ${o.auteur}`);
    if (detailLines.length) {
      l += `\n         └ ${detailLines[0]}`;
      for (let i = 1; i < detailLines.length; i++) l += `\n           ${detailLines[i]}`;
    }
    return l;
  };

  let txt = `${sep}\n`;
  txt += `  BARONNIE DE GARDEPOMME\n`;
  txt += `  ${label}\n`;
  txt += `  Du ${fmtDate(dateDebut)} au ${fmtDate(dateFin)}\n`;
  txt += `${sep}\n\n`;

  txt += `RECETTES\n${line}\n`;
  txt += recOps.length ? recOps.map(ligneOp).join('\n') + '\n' : '  Aucune recette.\n';
  txt += `${line}\n  ${pad('TOTAL RECETTES', 44)} ${padR(rec.toLocaleString('fr-FR') + ' sept.', 13)}\n\n`;

  txt += `DÉPENSES\n${line}\n`;
  txt += depOps.length ? depOps.map(ligneOp).join('\n') + '\n' : '  Aucune dépense.\n';
  txt += `${line}\n  ${pad('TOTAL DÉPENSES', 44)} ${padR(dep.toLocaleString('fr-FR') + ' sept.', 13)}\n\n`;

  txt += `${sep}\n`;
  const res = rec - dep;
  txt += `  RÉSULTAT DE LA SEMAINE : ${(res >= 0 ? '+' : '') + res.toLocaleString('fr-FR')} sept.\n`;
  txt += `${sep}\n`;
  return { txt, rec, dep, res };
}

function dlTxt(txt, filename) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([txt], { type: 'text/plain;charset=utf-8' }));
  a.download = filename;
  a.click();
}

// Début de la période à clôturer : lendemain de la dernière clôture manuelle,
// à défaut la plus ancienne opération.
function clotureDebut() {
  return periodeDebutCourante()
    || (DB.operations || []).map(o => o.date_op).filter(Boolean).sort()[0]
    || today();
}

// Aperçu en direct dans la fenêtre de clôture (nombre d'opérations concernées)
function clotureApercu() {
  const el = document.getElementById('cl-info');
  const to = document.getElementById('cl-fin')?.value;
  if (!el) return;
  const from = clotureDebut();
  if (!to) { el.textContent = ''; return; }
  if (to < from) { el.textContent = `La date doit être le ${fmtDate(from)} ou après.`; return; }
  const n = DB.operations.filter(o => o.date_op >= from && o.date_op <= to).length;
  el.textContent = n
    ? `${n} opération${n > 1 ? 's' : ''} du ${fmtDate(from)} au ${fmtDate(to)}.`
    : 'Aucune opération sur cette période.';
}

// Clôture la période en cours jusqu'à la date choisie (aujourd'hui par défaut).
// Tout se passe dans la fenêtre : si l'enregistrement en base échoue, l'erreur
// s'affiche dedans et RIEN n'est téléchargé ni réinitialisé (plus de clôture
// « à moitié faite »). Le .txt n'est généré qu'une fois la clôture sauvegardée.
function cloturerSemaine() {
  if (!canEdit('finances')) return;
  const from = clotureDebut();
  openModal({
    title: 'Clôturer la période',
    body: `<p class="modal-text">La période en cours est archivée avec un fichier .txt,
      et les paiements de salaires sont réinitialisés.</p>
      <div class="form-grid">
        <div class="field full">
          <label for="cl-fin">Clôturer jusqu'au (inclus)</label>
          <input id="cl-fin" type="date" value="${today()}" min="${from}" max="${today()}" oninput="clotureApercu()">
          <small>Aujourd'hui par défaut ; choisis une date antérieure si tu clôtures en retard.</small>
          <small id="cl-info"></small>
        </div>
      </div>`,
    okLabel: 'Clôturer',
    onOk: async () => {
      const to = document.getElementById('cl-fin').value;
      if (!to) return modalError('Choisis la date de fin de la période.');
      if (to < from) return modalError(`La date de fin doit être le ${fmtDate(from)} ou après.`);
      if (to > today()) return modalError('La date de fin ne peut pas être dans le futur.');
      const ops = DB.operations.filter(o => o.date_op >= from && o.date_op <= to);
      if (!ops.length) return modalError('Aucune opération sur cette période.');

      const solde     = soldeTresorAt(to);
      const periodKey = `${from}_${to}`;
      const label     = `Période du ${fmtDate(from)} au ${fmtDate(to)}`;
      const { txt, rec, dep, res } = genTxt(ops, label, from, to);
      const row = { semaine: periodKey, label, date_debut: from, date_fin: to,
        recettes: rec, depenses: dep, resultat: res, solde_fin: solde,
        contenu_txt: txt, closed_at: new Date().toISOString() };

      // 1) Enregistrement en base — une erreur remonte dans la fenêtre (modal-err)
      const existing = DB.semaines?.find(s => s.semaine === periodKey);
      if (existing) await apiUpdate('gp_semaines', existing.id, row);
      else await apiInsert('gp_semaines', row);

      // 2) Clôture sauvegardée : fichier, remise à zéro des salaires, rechargement
      clearSalairesPayes();
      const filename = `tresor_gardepomme_${from}_${to}.txt`;
      dlTxt(txt, filename);
      toast(`Période clôturée — ${filename} téléchargé.`);
      try { await reload(); }
      catch (e) {
        console.error(e);
        toast("Clôture enregistrée, mais l'affichage n'a pas pu se recharger : actualise la page.", 'err');
      }
    },
  });
  clotureApercu();
}

// Les .txt déjà enregistrés en base contiennent encore la ligne « SOLDE … » :
// on l'enlève au téléchargement (seule une ligne de résumé, en début de ligne,
// est retirée — jamais une opération ou un détail qui parlerait d'un solde).
function sansSolde(txt) {
  return String(txt || '').split('\n').filter(l => !/^ {0,4}solde\b/i.test(l)).join('\n');
}
function dlArchive(id) {
  const s = DB.semaines?.find(x => x.id === id);
  if (!s) return;
  dlTxt(sansSolde(s.contenu_txt), `tresor_gardepomme_${s.semaine}.txt`);
}

// ── Tableau visuel d'une période clôturée (en plus du .txt) ──────────
// Le contenu du .txt (recettes, dépenses, détails, auteurs, totaux, résultat) mis en page comme un
// registre sur parchemin, signé et scellé (sceaux Blancerf et Gardepomme), téléchargeable en .png.
// Comme le .txt recalculé et le dépliant, il part des opérations actuelles de la période.
// Lecture seule : rien n'est écrit en base. Le style (classes .rg-* et .cr-*) est dans styles/main.css.
const RG_LARGEUR = 720;                                          // largeur de l'image téléchargée (pixels CSS)
const rg2 = v => Math.round(v * 100) / 100;                      // évite les 0,1 + 0,2 = 0,30000000000000004
const rgNb = v => num(v).toLocaleString('fr-FR', { maximumFractionDigits: 2 }).replace(/\u202f/g, '\u00a0');   // espace insécable ordinaire : plus lisible que l'espace fine
const rgArchive = id => (DB.semaines || []).find(x => String(x.id) === String(id));
const RG_MOIS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
function rgJour(iso) {                                           // 'AAAA-MM-JJ' → '3 déc.' (sans fuseau horaire)
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
  return m && RG_MOIS[+m[2] - 1] ? `${+m[3]}\u00a0${RG_MOIS[+m[2] - 1]}` : '—';
}

// Les données du tableau : les mêmes que celles du .txt
function tableauData(s) {
  const iso = /^\d{4}-\d{2}-\d{2}$/;
  const datesOk = iso.test(String(s.date_debut || '')) && iso.test(String(s.date_fin || '')) && s.date_debut <= s.date_fin;
  // Ordre chronologique (à date égale, l'ordre du registre est gardé)
  const ops = datesOk
    ? (DB.operations || []).filter(o => o.date_op >= s.date_debut && o.date_op <= s.date_fin)
        .sort((a, b) => String(a.date_op).localeCompare(String(b.date_op)))
    : [];
  const rec = ops.filter(o => o.sens === 'Recette');
  const dep = ops.filter(o => o.sens === 'Dépense');
  const total = l => rg2(l.reduce((t, o) => t + num(o.montant), 0));
  // Sans dates exploitables on ne retrouve pas les opérations : on garde les totaux enregistrés à la clôture.
  const totRec = datesOk ? total(rec) : rg2(num(s.recettes));
  const totDep = datesOk ? total(dep) : rg2(num(s.depenses));
  return { s, datesOk, rec, dep, totRec, totDep, res: rg2(totRec - totDep) };
}

// Une partie du registre (recettes ou dépenses). compact : écran étroit, la catégorie passe sous le libellé.
function rgPartie(titre, liste, total, sens, compact) {
  const cls = sens === 'Recette' ? 'rg-in' : 'rg-out';
  const cols = compact ? 3 : 4;
  const lignes = liste.length ? liste.map(o => {
    const cat = String(o.categorie || '').trim();
    // Détails comme dans le .txt : une ligne par retour à la ligne, lignes vides retirées, puis l'auteur
    const details = String(o.details ?? '').replace(/\r\n?/g, '\n').split('\n').map(x => x.trim()).filter(Boolean);
    return `
        <tr>
          <td class="rg-date">${rgJour(o.date_op)}</td>
          <td class="rg-lib"><span class="rg-lib-nom">${esc(o.libelle || '—')}</span>`
      + (o.auteur ? ` <span class="rg-auteur">par ${esc(o.auteur)}</span>` : '')
      + (compact && cat ? ` <span class="rg-cat-inline">${esc(cat)}</span>` : '')
      + (details.length ? ` <span class="rg-details">${details.map(esc).join('<br>')}</span>` : '')
      + `</td>
          ${compact ? '' : `<td class="rg-cat">${esc(cat)}</td>`}
          <td class="rg-mt ${cls}">${rgNb(o.montant)}</td>
        </tr>`;
  }).join('') : `
        <tr><td colspan="${cols}" class="rg-vide">${sens === 'Recette' ? 'Aucune recette.' : 'Aucune dépense.'}</td></tr>`;
  return `
    <section class="rg-section">
      <h3 class="cr-section-title rg-section-titre"><span class="${cls}">${titre}</span> `
    + `<span class="rg-compte">${liste.length} opération${liste.length > 1 ? 's' : ''}</span></h3>
      <table class="rg-table">
        <thead><tr><th class="rg-c-date">Date</th><th>Libellé</th>${compact ? '' : '<th class="rg-c-cat">Catégorie</th>'}<th class="rg-c-mt rg-mt">Septims</th></tr></thead>
        <tbody>${lignes}
        </tbody>
        <tfoot><tr><td colspan="${cols - 1}" class="rg-tot-lib">Total des ${titre.toLowerCase()}</td><td class="rg-mt ${cls}">${rgNb(total)}</td></tr></tfoot>
      </table>
    </section>`;
}

// Le parchemin complet
function tableauParchemin(d, { compact = false } = {}) {
  const s = d.s;
  const signe = d.res > 0 ? '+\u00a0' : d.res < 0 ? '−\u00a0' : '';
  const clsRes = d.res > 0 ? 'rg-in' : d.res < 0 ? 'rg-out' : '';
  const sansEsp = x => String(x || '').replace(/\s+/g, ' ');
  const dates = d.datesOk && !sansEsp(s.label).includes(sansEsp(fmtDate(s.date_fin)))   // déjà dans le libellé : pas de doublon
    ? `Du ${fmtDate(s.date_debut)} au ${fmtDate(s.date_fin)}` : '';
  const arrete = s.closed_at && fmtDate(s.closed_at) !== '—' ? `Arrêté le ${fmtDate(s.closed_at)}, en` : 'Arrêté en';
  return `
  <div class="cr-parchment rg-parchment${compact ? ' rg-compact' : ''}">
    <div class="cr-ornament">❧</div>
    <h2 class="cr-title">Baronnie de Gardepomme</h2>
    <p class="cr-subtitle">Registre de la trésorerie</p>
    <div class="cr-divider"><span>✦</span></div>
    <p class="rg-periode">${esc(s.label || '')}</p>
    ${dates ? `<p class="rg-dates">${esc(dates)}</p>` : ''}
    ${d.datesOk
      ? rgPartie('Recettes', d.rec, d.totRec, 'Recette', compact) + rgPartie('Dépenses', d.dep, d.totDep, 'Dépense', compact)
      : `<p class="rg-sans-detail">Le détail des opérations n'est pas disponible pour cette période : seuls les totaux enregistrés à la clôture sont repris.</p>`}
    <div class="rg-resultat">
      <span class="rg-resultat-lib">Résultat de la période</span>
      <strong class="rg-resultat-val ${clsRes}">${signe}${rgNb(Math.abs(d.res))} <span class="rg-unite">septims</span></strong>
      <span class="rg-resultat-calc"><span class="rg-n rg-in">${rgNb(d.totRec)}</span> de recettes − <span class="rg-n rg-out">${rgNb(d.totDep)}</span> de dépenses</span>
    </div>
    <div class="cr-divider"><span>✦</span></div>
    <div class="rg-signature">
      <img src="assets/blancerf_sceau.png" alt="Sceau des Blancerf" class="rg-sceau">
      <p class="cr-footer">
        ${arrete} la baronnie de Gardepomme, vassale du Comté de Bruma.
        <span class="cr-footer-sig">Haldor Blancerf, Baron de Gardepomme</span>
      </p>
      <img src="assets/gardepomme_sceau.png" alt="Sceau de Gardepomme" class="rg-sceau">
    </div>
  </div>`;
}

// Fenêtre « Voir le tableau » (lecture seule : le bouton de gauche devient « Fermer »)
function openTableau(id) {
  const s = rgArchive(id);
  if (!s) return;
  const d = tableauData(s);
  // Les totaux enregistrés à la clôture peuvent différer des opérations actuelles (opération saisie hors du livret…)
  const ecart = d.datesOk && (Math.abs(num(s.recettes) - d.totRec) > 0.005 || Math.abs(num(s.depenses) - d.totDep) > 0.005);
  const note = ecart
    ? `<p class="muted-text rg-note">Les totaux du tableau des archives (recettes ${esc(septims(s.recettes))}, dépenses ${esc(septims(s.depenses))}) ne correspondent plus aux opérations actuelles de la période : ce registre utilise les opérations actuelles. `
      + `Enregistre à nouveau une opération de la période pour mettre l'archive (et son .txt) à jour.</p>`
    : '';
  const fermer = document.querySelector('#modal footer .btn-ghost');
  openModal({
    title: 'Registre de la période',
    wide: true,
    body: `<div class="cr-toolbar"><button class="btn btn-primary" onclick="exportTableauPng('${s.id}')">Télécharger .png</button></div>`
      + tableauParchemin(d, { compact: window.innerWidth < 720 }) + note,
    onCancel: () => { if (fermer) fermer.textContent = 'Annuler'; },
  });
  if (fermer) { fermer.textContent = 'Fermer'; setTimeout(() => fermer.focus(), 60); }
}

// Télécharge le tableau en image : on le dessine hors écran à largeur et taille de texte fixes,
// pour que l'image soit toujours la même, sur téléphone comme sur ordinateur.
async function exportTableauPng(id) {
  const s = rgArchive(id);
  if (!s) return;
  if (typeof html2canvas === 'undefined') { toast("Export indisponible : la bibliothèque d'image n'est pas chargée.", 'err'); return; }
  toast("Génération de l'image…");
  const hote = document.createElement('div');
  hote.setAttribute('aria-hidden', 'true');
  hote.style.cssText = `position:fixed;left:-10000px;top:0;width:${RG_LARGEUR}px;pointer-events:none`;
  hote.innerHTML = tableauParchemin(tableauData(s), { compact: false });
  document.body.appendChild(hote);
  try {
    const el = hote.firstElementChild;
    el.style.cssText = `width:${RG_LARGEUR}px;max-width:none;margin:0;box-shadow:none;font-size:17px`;
    await Promise.all([
      document.fonts?.ready,
      ...[...hote.querySelectorAll('img')].map(img => (img.decode ? img.decode().catch(() => {}) : null)),
    ]);
    // Très longue période : on réduit la résolution pour rester sous la taille maximale d'une image du navigateur
    const scale = Math.max(1, Math.min(2, 30000 / Math.max(1, el.offsetHeight)));
    const canvas = await html2canvas(el, { backgroundColor: '#F7EDCC', scale, useCORS: true, allowTaint: true, logging: false });
    const a = document.createElement('a');
    a.href = canvas.toDataURL('image/png');
    a.download = `tresor_gardepomme_${String(s.semaine || s.date_debut || 'periode').replace(/[^\w.-]+/g, '_')}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    toast('Image téléchargée.');
  } catch (e) {
    console.error('[Gardepomme] Export du tableau impossible', e);
    toast("Erreur lors de la génération de l'image.", 'err');
  } finally {
    hote.remove();
  }
}

// ── Archives : recalcul après modification d'une opération ───────────
// Une archive = totaux + .txt enregistrés à la clôture. Quand on ajoute, corrige ou
// supprime une opération datée dans une période clôturée, on recalcule ces archives
// (le solde final enregistré n'est plus affiché : il n'est pas touché).
function archivesCouvrant(date) {
  if (!date) return [];
  return (DB.semaines || []).filter(s => s.date_debut && s.date_fin && date >= s.date_debut && date <= s.date_fin);
}
async function recalcArchives(dates) {
  const touchees = [];
  for (const d of dates || []) {
    for (const s of archivesCouvrant(d)) if (!touchees.includes(s)) touchees.push(s);
  }
  let ok = 0, erreur = null;
  for (const s of touchees) {
    try {
      const ops = (DB.operations || []).filter(o => o.date_op >= s.date_debut && o.date_op <= s.date_fin);
      const { txt, rec, dep, res } = genTxt(ops, s.label, s.date_debut, s.date_fin);
      const patch = { recettes: rec, depenses: dep, resultat: res, contenu_txt: txt };
      await apiUpdate('gp_semaines', s.id, patch);
      Object.assign(s, patch);
      ok++;
    } catch (e) {
      console.error('[Gardepomme] Recalcul impossible pour', s.label, e);
      erreur = erreur || e;
    }
  }
  return { ok, erreur };
}
// Après l'enregistrement d'une opération : recharge, recalcule les archives concernées, réaffiche.
// (Si le rechargement échoue, l'erreur s'affiche dans la fenêtre, comme avant.)
async function afterOpChange(dates) {
  await loadData();
  const { ok, erreur } = await recalcArchives(dates);
  renderActive();
  if (erreur) toast(`Opération enregistrée, mais l'archive n'a pas pu être recalculée (${errMsg(erreur)}). Enregistre à nouveau l'opération pour réessayer.`, 'err');
  else if (ok) toast(ok === 1 ? 'Archive recalculée (totaux et .txt).' : `${ok} archives recalculées (totaux et .txt).`);
}
// Dans la fenêtre de modification : prévient quand l'opération appartient à une période clôturée
function noteArchive(row) {
  const n = row ? archivesCouvrant(row.date_op).length : 0;
  const body = document.getElementById('modal-body');
  if (!n || !body) return;
  body.insertAdjacentHTML('beforeend',
    `<p class="muted-text" style="margin-top:.8rem;font-size:.9rem">Cette opération fait partie ${n > 1 ? 'de périodes clôturées' : "d'une période clôturée"} : à l'enregistrement, `
    + `${n > 1 ? 'les totaux et les .txt des archives concernées seront recalculés' : "les totaux et le .txt de l'archive seront recalculés"}.</p>`);
}

// ── Actions ──────────────────────────────────────────────────────────
function finSetTab(k) { finTab = k; renderActive(); }
function finSetPeriode(p) { finPeriode = p; renderActive(); }
function exportTxt() {
  const ops = opsPeriode();
  if (!ops.length) { toast('Aucune opération sur cette période.'); return; }
  const datesTri = ops.map(o => o.date_op).filter(Boolean).sort();
  const from  = datesTri[0];
  const to    = datesTri[datesTri.length - 1];
  const periodeLabels = {
    semaine: 'Période en cours',
    tout:    'Depuis le début',
    '7j':   '7 derniers jours',
    '30j':  '30 derniers jours',
    mois:   'Ce mois-ci',
  };
  const label = periodeLabels[finPeriode] || finPeriode;
  const { txt } = genTxt(ops, label, from, to);
  dlTxt(txt, `tresor_gardepomme_${from}_${to}.txt`);
}
function filterOps() {
  filterTable('op-tbody', 'op-q', {
    sens: document.getElementById('op-sens')?.value || '',
    cat:  document.getElementById('op-cat')?.value  || '',
  });
}
function editOp(id) {
  const row = id ? DB.operations.find(o => o.id === id) : null;
  // Opération automatique (Salaires, Impôts, Taxes) : sa catégorie reste dans la liste, sinon
  // le formulaire la remplacerait par « Vente » à l'enregistrement.
  const fields = row?.categorie && !OP_CATEGORIES_MANUEL.includes(row.categorie)
    ? OP_FIELDS.map(f => f.key === 'categorie' ? { ...f, options: [...f.options, row.categorie] } : f)
    : OP_FIELDS;
  let nouvelleDate = null;
  openEditor({
    table: 'gp_operations', section: 'finances', title: 'opération', fields, row,
    transform: d => {
      nouvelleDate = d.date_op;
      const cat = d.categorie;
      let sens = sensFromCategorie(cat);
      if (!sens) {
        // Amende : on demande le sens via un champ caché qu'on ajoute dynamiquement.
        // Salaires / Impôts / Taxes : on garde le sens d'origine.
        const el = document.getElementById('f-amende-sens');
        sens = el ? el.value : (row && cat === row.categorie ? row.sens : 'Recette');
      }
      return { ...d, sens, auteur: currentAuthor() };
    },
    // recharge + recalcule les archives qui couvrent l'ancienne et la nouvelle date
    after: () => afterOpChange([row?.date_op, nouvelleDate]),
    onBodyReady: () => { injectAmendeSens(row?.sens); noteArchive(row); },
  });
}

function injectAmendeSens(currentSens) {
  const catEl = document.getElementById('f-categorie');
  if (!catEl) return;
  catEl.addEventListener('change', () => toggleAmendeSens(catEl.value));
  toggleAmendeSens(catEl.value, currentSens);
}

function toggleAmendeSens(cat, currentSens) {
  const existing = document.getElementById('amende-sens-wrap');
  if (cat !== 'Amende') { if (existing) existing.remove(); return; }
  if (existing) return;
  const wrap = document.createElement('div');
  wrap.id = 'amende-sens-wrap';
  wrap.className = 'field';
  wrap.innerHTML = `<label for="f-amende-sens">Sens de l'amende</label>
    <select id="f-amende-sens">
      <option value="Recette"${currentSens !== 'Dépense' ? ' selected' : ''}>Reçue (Recette)</option>
      <option value="Dépense"${currentSens === 'Dépense' ? ' selected' : ''}>Payée (Dépense)</option>
    </select>`;
  const grid = document.querySelector('#modal-body .form-grid');
  if (grid) grid.insertBefore(wrap, grid.children[1]);
}
function delOp(id) {
  const o = DB.operations.find(x => x.id === id);
  removeRow({ table: 'gp_operations', section: 'finances', id,
    label: `${o?.libelle} (${septims(o?.montant)})`, after: () => afterOpChange([o?.date_op]) });
}
