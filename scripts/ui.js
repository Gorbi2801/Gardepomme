// ══════════════════════════════════════════════════════════════════════
//  NAVIGATION & CHARGEMENT
// ══════════════════════════════════════════════════════════════════════
const RENDERERS = {};   // section → fonction de rendu (remplies par chaque module)

async function loadData() {
  const [membres, commerces, lois, operations, impots, recettes, semaines, agrements, contrats, catalogue, params] = await Promise.all([
    // Les boutiques ne bloquent jamais le reste du livret (voir plus bas)
    Promise.all([loadBoutique('alch'), loadBoutique('lapin'), loadPlanningLapin()]),
    apiList('gp_membres', 'prenom'),
    apiList('gp_commerces', 'nom'),
    apiList('gp_lois', 'ordre'),
    apiList('gp_operations', 'date_op', false),
    apiList('gp_impots', 'echeance'),
    apiList('gp_recettes', 'ordre'),
    apiList('gp_semaines', 'date_debut', false),
    apiList('gp_agrements', 'created_at'),
    apiList('gp_contrats', 'created_at'),
    apiList('gp_catalogue', 'nom'),
    apiList('gp_parametres', 'cle'),
  ]).then(r => r.slice(1));
  Object.assign(DB, { membres, commerces, lois, operations, impots, recettes, semaines, agrements, contrats, catalogue });
  params.forEach(p => { DB.params[p.cle] = p.valeur; });
}

async function refreshAll() {
  setLoading(true);
  try {
    await loadData();
    // La clôture automatique est désactivée — utiliser le bouton "Clôturer la semaine"
    // dans la section Trésor pour archiver manuellement.
    renderNav();
    renderActive();
  } catch (e) {
    console.error(e);
    document.getElementById('page').innerHTML =
      `<div class="sheet"><h2>Le livret n'a pas pu être chargé</h2><p>${esc(errMsg(e))}</p>
       <p>Si c'est la première installation, vérifie que <code>supabase/sql/01_schema.sql</code> a bien été exécuté.</p></div>`;
  } finally { setLoading(false); }
}

// Boutiques : chargées à part, pour que le livret reste utilisable si les tables de l'une d'elles manquent.
// Les données sont rangées dans DB.boutiques[id], sans jamais remplacer l'objet (boutique.js garde une référence dessus).
async function loadBoutique(id) {
  const t = tablesBoutique(id), d = DB.boutiques[id];
  try {
    const [stock, contrats, achats, commandes] = await Promise.all([
      apiList(t.stock, 'nom'),
      apiList(t.contrats, 'created_at'),
      apiList(t.achats, 'date_achat', false),
      apiList(t.commandes, 'created_at', false),
    ]);
    Object.assign(d, { stock, contrats, achats, commandes, ok: true });
  } catch (e) {
    console.warn(`[Gardepomme] Boutique « ${id} » indisponible :`, errMsg(e));
    Object.assign(d, { stock: [], contrats: [], achats: [], commandes: [], ok: false });
  }
}
async function loadPlanningLapin() {
  const d = DB.boutiques.lapin;
  try { Object.assign(d, { planning: await apiList('gp_lapin_planning', 'date_jour'), planningOk: true }); }
  catch (e) {
    console.warn('[Gardepomme] Planning du Lapin des Brumes indisponible :', errMsg(e));
    Object.assign(d, { planning: [], planningOk: false });
  }
}

// Recharge les données puis ré-affiche la section courante (après une écriture)
async function reload() { await loadData(); renderActive(); }

// Petites icônes dessinées au trait (or sur le cuir), une par section
const NAV_ICONS = {
  accueil:   '<path d="M12 3l2.4 6.6L21 12l-6.6 2.4L12 21l-2.4-6.6L3 12l6.6-2.4z"/>',
  effectifs: '<circle cx="9" cy="8" r="3"/><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6"/><circle cx="17" cy="9" r="2.4"/><path d="M15.6 14.2c3 .3 5.4 2.7 5.4 5.8"/>',
  commerces: '<path d="M3 9l2-5h14l2 5"/><path d="M3 9a3 3 0 0 0 6 0 3 3 0 0 0 6 0 3 3 0 0 0 6 0"/><path d="M5 12v8h14v-8M10 20v-5h4v5"/>',
  codex:     '<path d="M12 6c-2-1.5-5-2-8-1.5V19c3-.5 6 0 8 1.5 2-1.5 5-2 8-1.5V4.5c-3-.5-6 0-8 1.5zM12 6v14.5"/>',
  finances:  '<path d="M8.5 5h7l-1.5 3.6c3.2 1.4 5.5 4.6 5.5 7.6 0 2.6-2 4.8-4.6 4.8H9.1c-2.6 0-4.6-2.2-4.6-4.8 0-3 2.3-6.2 5.5-7.6zM10 8.6h4"/>',
  impots:    '<path d="M12 4v16M7.5 20h9M5 7h14M5 7l-3 6a3 3 0 0 0 6 0zM19 7l-3 6a3 3 0 0 0 6 0z"/>',
  contrats:  '<path d="M6 4h11a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M9 9h6M9 12.5h6"/><circle cx="15" cy="17" r="2" fill="currentColor"/>',
  catalogue: '<path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r="1"/><circle cx="4.5" cy="12" r="1"/><circle cx="4.5" cy="18" r="1"/>',
  recettes:  '<path d="M3.5 11h17a8.5 8.5 0 0 1-17 0zM8 20.5h8M13 11l5.5-7.5"/>',
  journal:   '<circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3.5 2"/>',
  alch_commandes: '<path d="M20 3.5C12 4.5 7 9.5 5 19M20 3.5c-1 6-5 10.5-11 11.5M4 20.5l2-2"/>',
  alch_stock:     '<path d="M9 3h6M10 3v6l-5 9a2 2 0 0 0 1.7 3h10.6a2 2 0 0 0 1.7-3l-5-9V3M7.4 15h9.2"/>',
  lapin_commandes: '<path d="M20 3.5C12 4.5 7 9.5 5 19M20 3.5c-1 6-5 10.5-11 11.5M4 20.5l2-2"/>',
  lapin_stock:     '<path d="M5.5 8h10v11a1.5 1.5 0 0 1-1.5 1.5H7A1.5 1.5 0 0 1 5.5 19zM15.5 10.5H18a2 2 0 0 1 2 2v2.5a2 2 0 0 1-2 2h-2.5M9 11.5v5.5M12 11.5v5.5M5.5 8C4.6 5.5 6.6 4 8.3 4.8 9.2 3 12 3 12.8 4.8c1.9-.6 3.4 1 2.7 3.2"/>',
  lapin_planning:  '<path d="M4 6h16v14H4zM4 10.5h16M8.5 3.5V8M15.5 3.5V8"/><path d="M8 14h2.5M13.5 14H16M8 17h2.5"/>',
};
function navIcon(k) {
  return `<svg class="nav-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${NAV_ICONS[k] || NAV_ICONS.accueil}</svg>`;
}

function renderNav() {
  const nav = document.getElementById('nav');
  const haut = nav.scrollTop;
  let groupe = '';
  nav.innerHTML = Object.entries(SECTIONS).filter(([k]) => canSee(k)).map(([k, s]) => {
    const badge = navBadge(k);
    // Titre de séparation avant la première section d'un groupe (ex. « Le Lapin des Brumes »)
    const sep = s.groupe && s.groupe !== groupe ? `<p class="nav-sep">${esc(s.groupe)}</p>` : '';
    groupe = s.groupe || '';
    return `${sep}<button class="nav-btn${k === activeSection ? ' active' : ''}" onclick="go('${k}')"${k === activeSection ? ' aria-current="page"' : ''}>
      ${navIcon(k)}<span>${esc(s.label)}</span>${badge ? `<span class="nav-badge">${badge}</span>` : ''}${canEdit(k) && s.editable ? '<span class="nav-pen" title="Tu peux modifier cette section">✎</span>' : ''}
    </button>`;
  }).join('');
  ajusterCouverture();
  const actif = nav.querySelector('.nav-btn.active');
  // Menu plus haut que l'écran : on garde la position, en s'assurant que la page ouverte reste visible
  if (actif && nav.scrollHeight > nav.clientHeight + 1) {
    const y = actif.offsetTop - nav.offsetTop, marge = 44;
    nav.scrollTop = Math.max(Math.min(haut, y - marge), y + actif.offsetHeight + marge - nav.clientHeight);
  }
  // Sur téléphone, les signets défilent sur le côté : on amène celui de la page ouverte au milieu
  if (actif && nav.scrollWidth > nav.clientWidth + 1) {
    nav.scrollLeft = actif.offsetLeft - nav.offsetLeft - (nav.clientWidth - actif.offsetWidth) / 2;
  }
}

// Sur un écran d'ordinateur peu haut, le menu ne tient pas dans la couverture : on resserre d'abord les lignes,
// puis, si ça ne suffit pas, la liste des sections défile (sinon tout reste fixe et le signet de la page
// ouverte dépasse sur le livre)
function ajusterCouverture() {
  const c = document.querySelector('.couverture');
  if (!c) return;
  c.classList.remove('serre', 'defile');
  if (window.matchMedia?.('(max-width: 800px)').matches) return;
  const deborde = () => c.scrollHeight > c.clientHeight + 1;
  if (deborde()) c.classList.add('serre');
  if (deborde()) c.classList.add('defile');
}
let _couvRaf = 0;
window.addEventListener('resize', () => { cancelAnimationFrame(_couvRaf); _couvRaf = requestAnimationFrame(ajusterCouverture); });
document.fonts?.ready.then(ajusterCouverture);

function navBadge(k) {
  if (k === 'impots') {
    const late = DB.impots.filter(i => i.statut !== 'Payé' && i.echeance && i.echeance < today()).length;
    return late ? `${late} en retard` : '';
  }
  return '';
}

function go(sec) {
  if (!canSee(sec)) return;
  activeSection = sec;
  history.replaceState(null, '', '#' + sec);
  renderNav();
  renderActive();
  document.getElementById('page').focus({ preventScroll: true });
  window.scrollTo({ top: 0 });
  document.body.classList.remove('nav-open');
  document.querySelector('.nav-toggle')?.setAttribute('aria-expanded', 'false');
}

function renderActive() {
  if (!canSee(activeSection)) {
    // Section devenue inaccessible (lien #journal, ou on quitte le mode intendance depuis l'Historique) :
    // retour au tableau de bord, menu et adresse remis d'équerre.
    activeSection = 'accueil';
    history.replaceState(null, '', '#accueil');
    renderNav();
  }
  const fn = RENDERERS[activeSection];
  document.getElementById('page').innerHTML = fn ? folioHead() + fn() : '';
  const after = RENDERERS[activeSection + ':after'];
  if (after) after();
}

// En-tête courant de chaque page du registre : date du jour, titre (ou nom de la boutique), numéro de folio (fixe par section)
const ROMAINS = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII', 'XIII', 'XIV', 'XV', 'XVI', 'XVII', 'XVIII', 'XIX', 'XX'];
function folioHead() {
  const n = Object.keys(SECTIONS).indexOf(activeSection);
  return `<p class="folio"><span>${fmtDate(today())}</span><span class="folio-titre">${esc(SECTIONS[activeSection]?.groupe || 'Registre de la baronnie de Gardepomme')}</span><span>Folio ${ROMAINS[n] || n + 1}</span></p>`;
}

function sectionHead(title, lead) {
  return `<header class="page-head"><h2>${esc(title)}</h2>${lead ? `<p>${lead}</p>` : ''}</header>`;
}

// Filtre texte simple sur les lignes d'un tableau (data-s = texte normalisé)
function filterTable(tbodyId, inputId, extra = {}) {
  const q = norm(document.getElementById(inputId)?.value || '');
  document.querySelectorAll(`#${tbodyId} tr[data-s]`).forEach(tr => {
    const okQ = !q || tr.dataset.s.includes(q);
    const okX = Object.entries(extra).every(([attr, val]) => !val || tr.dataset[attr] === val);
    tr.hidden = !(okQ && okX);
  });
}

// Tri par clic sur l'en-tête (data-sort = valeur, data-num pour les nombres)
function sortBy(th) {
  const table = th.closest('table');
  const idx = [...th.parentNode.children].indexOf(th);
  const dir = th.dataset.dir === 'asc' ? 'desc' : 'asc';
  table.querySelectorAll('th').forEach(t => { delete t.dataset.dir; t.removeAttribute('aria-sort'); });
  th.dataset.dir = dir;
  th.setAttribute('aria-sort', dir === 'asc' ? 'ascending' : 'descending');
  const tbody = table.tBodies[0];
  const rows = [...tbody.querySelectorAll('tr[data-s]')];
  const val = tr => { const c = tr.children[idx]; return c?.dataset.sort ?? c?.textContent.trim() ?? ''; };
  rows.sort((a, b) => {
    const va = val(a), vb = val(b);
    const na = Number(va), nb = Number(vb);
    const r = (va !== '' && vb !== '' && !isNaN(na) && !isNaN(nb)) ? na - nb : va.localeCompare(vb, 'fr');
    return dir === 'asc' ? r : -r;
  });
  rows.forEach(r => tbody.appendChild(r));
}
function th(label, cls = '') { return `<th class="${cls}"><button class="th-sort" onclick="sortBy(this.parentNode)">${esc(label)}</button></th>`; }

// Export CSV d'un tableau visible
function exportCsv(tableId, filename) {
  const table = document.getElementById(tableId);
  if (!table) return;
  const rows = [...table.querySelectorAll('tr')].filter(tr => !tr.hidden && !tr.classList.contains('empty'));
  const csv = rows.map(tr => [...tr.children].filter(c => !c.classList.contains('actions'))
    .map(c => `"${c.textContent.trim().replace(/"/g, '""')}"`).join(';')).join('\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' }));
  a.download = filename;
  a.click();
}

function toggleNav() {
  const open = document.body.classList.toggle('nav-open');
  document.querySelector('.nav-toggle')?.setAttribute('aria-expanded', String(open));
}
