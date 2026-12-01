/* =========================================================================
   ConsoDevEcoMaZ — console développeur d'EcoMaZ
   Application volontairement SÉPARÉE du site client (fichiers différents,
   déploiement différent, adresse différente). Le code de gestion des
   écoles clientes n'existe nulle part dans les fichiers du site client —
   ce n'est pas juste caché, il n'est physiquement pas dedans.

   Seul un compte dont le profil a le rôle "developpeur" peut s'en servir ;
   ce compte, à l'inverse, n'a aucun droit sur les données d'une école
   (élèves, notes, comptabilité...) — voir supabase/schema.sql section 14.
   ========================================================================= */

const $  = (sel, root=document) => root.querySelector(sel);
const $$ = (sel, root=document) => Array.from(root.querySelectorAll(sel));

function escapeHtml(str){
  return String(str ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}

// Quand une fonction Edge répond avec un code d'erreur, supabase-js met
// "error" à un message générique ("Edge Function returned a non-2xx status
// code") — le vrai message est dans le corps de la réponse, accessible via
// error.context (l'objet Response brut).
async function messageErreurFonction(error){
  try{
    if(error?.context?.json){
      const corps = await error.context.json();
      if(corps?.error) return corps.error;
    }
  }catch(_e){ /* corps non-JSON ou déjà consommé : on retombe sur error.message */ }
  return error?.message || 'Erreur inconnue';
}

function toast(msg){
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toast._t);
  toast._t = setTimeout(()=>t.classList.remove('show'), 2200);
}

function openModal(title, bodyHtml){
  $('#modalTitle').textContent = title;
  $('#modalBody').innerHTML = bodyHtml;
  $('#modalBackdrop').classList.add('open');
}
function closeModal(){
  $('#modalBackdrop').classList.remove('open');
  $('#modalBody').innerHTML = '';
}
$('#modalClose').addEventListener('click', closeModal);
$('#modalBackdrop').addEventListener('click', e=>{ if(e.target.id==='modalBackdrop') closeModal(); });

/* ---------------------------------------------------------------------
   ÉCRAN DE CONNEXION
   --------------------------------------------------------------------- */
function renderLoginGate(error, loading){
  return `
    <div class="login-card">
      <div class="login-logo">🛠️</div>
      <h1>ConsoDevEcoMaZ</h1>
      <div class="sub">Accès réservé — gestion des écoles clientes EcoMaZ</div>
      <form class="pin-pad" onsubmit="return handleLoginSubmit(event)">
        <div class="field" style="text-align:left;margin-bottom:10px;">
          <label>Email</label>
          <input type="email" id="loginEmail" required autocomplete="username" autocapitalize="off" autocorrect="off" spellcheck="false" inputmode="email" autofocus>
        </div>
        <div class="field" style="text-align:left;">
          <label>Mot de passe</label>
          <input type="password" id="loginPassword" required autocomplete="current-password">
        </div>
        <div class="pin-error">${error ? escapeHtml(error) : ''}</div>
        <button class="btn" type="submit" style="width:100%;margin-top:14px;" ${loading?'disabled':''}>${loading?'Connexion…':'Se connecter'}</button>
      </form>
      ${consoleInstallee() ? '' : `<button type="button" class="btn-install btn-install-login" onclick="installerConsole()">📲 Télécharger l’application ConsoDevEcoMaZ</button>
      <div class="hint-install">Installez la console sur ce téléphone ou cet ordinateur : elle s’ouvrira d’un seul toucher, comme une application.</div>`}
    </div>`;
}
function showLoginGate(error){
  $('#appRoot').style.display = 'none';
  $('#loginGate').classList.add('open');
  $('#loginGate').innerHTML = renderLoginGate(error);
  majBoutonsInstallation();
}

async function handleLoginSubmit(ev){
  ev.preventDefault();
  const email = $('#loginEmail').value.trim().toLowerCase();
  const password = $('#loginPassword').value;
  $('#loginGate').innerHTML = renderLoginGate('', true);
  const res = await connexion(email, password);
  if(!res.ok){ showLoginGate(res.message); return false; }
  if(session.role !== 'developpeur'){
    await deconnexion();
    showLoginGate("Ce compte n'a pas accès à la console développeur.");
    return false;
  }
  entrerConsole();
  return false;
}

function entrerConsole(){
  $('#loginGate').classList.remove('open');
  $('#appRoot').style.display = '';
  $('#devNomComplet').textContent = session.nomComplet || '';
  renderConsole();
  startIdleWatcher();
}

async function deconnecter(){
  stopIdleWatcher();
  await deconnexion();
  showLoginGate();
}
$('#btnLogout').addEventListener('click', deconnecter);

/* ---------------------------------------------------------------------
   AUTO-VERROUILLAGE PAR INACTIVITÉ — même mécanisme que le site client
   (10 min). Particulièrement important ici : cette console peut créer,
   suspendre et supprimer des écoles clientes, et configurer des
   identifiants de paiement Mobile Money.
   --------------------------------------------------------------------- */
const IDLE_TIMEOUT_MS = 10*60*1000;
let idleTimer = null;
function resetIdleTimer(){
  clearTimeout(idleTimer);
  idleTimer = setTimeout(()=>{
    toast('Session verrouillée pour inactivité');
    deconnecter();
  }, IDLE_TIMEOUT_MS);
}
function startIdleWatcher(){
  ['mousemove','mousedown','keydown','touchstart','scroll'].forEach(ev=>document.addEventListener(ev, resetIdleTimer));
  resetIdleTimer();
}
function stopIdleWatcher(){
  clearTimeout(idleTimer);
  ['mousemove','mousedown','keydown','touchstart','scroll'].forEach(ev=>document.removeEventListener(ev, resetIdleTimer));
}

/* ---------------------------------------------------------------------
   CONSOLE — liste des écoles clientes, création, activation/suspension
   --------------------------------------------------------------------- */
let devEcoles = [];
let filtreEcoles = '';
let pageEcoles = 1;
const TAILLE_PAGE_ECOLES = 15;

async function renderConsole(){
  try{
    const { data, error } = await sb.from('ecoles').select('*').order('nom_ecole');
    if(error) throw error;
    devEcoles = rowsToCamel(data);
  }catch(e){
    devEcoles = [];
    toast('Erreur de chargement : ' + e.message);
  }
  // Santé des écoles : uniquement des comptes, jamais de données personnelles
  try{
    const { data, error } = await sb.rpc('sante_ecoles');
    if(error) throw error;
    devSante = {};
    rowsToCamel(data || []).forEach(r => { devSante[r.ecoleId] = r; });
  }catch(_e){ devSante = {}; }
  // Erreurs rencontrées dans les applications (14 derniers jours)
  try{
    const { data, error } = await sb.rpc('erreurs_recentes', { p_jours: 14 });
    if(error) throw error;
    devErreurs = rowsToCamel(data || []);
  }catch(_e){ devErreurs = []; }
  pageEcoles = 1;
  renderOngletConsole();   // console-pilote.js : Tour de contrôle par défaut
}

function filtrerEcoles(valeur){
  filtreEcoles = valeur;
  pageEcoles = 1;
  renderVueEcoles();
  const input = document.getElementById('rechercheEcoles');
  if(input){ input.focus(); const pos = input.value.length; input.setSelectionRange(pos, pos); }
}
function changerPageEcoles(page){
  pageEcoles = page;
  renderVueEcoles();
}

let devSante = {};
let devErreurs = [];
function renderErreursRecentes(){
  const nom = id => (devEcoles.find(e => e.id === id) || {}).nomEcole || '—';
  const page = u => { try{ return new URL(u).pathname.split('/').pop() || 'index.html'; }catch(_e){ return u || '—'; } };
  return `<div class="panel">
    <div class="panel-head"><div><h2>🐞 Erreurs récentes (14 jours)</h2><div class="sub">Bugs rencontrés par les utilisateurs dans les applications — à transmettre à Claude pour correction</div></div></div>
    ${!devErreurs.length ? '<div class="hint">✅ Aucune erreur enregistrée ces 14 derniers jours.</div>' : `<div class="table-wrap"><table>
      <thead><tr><th>Dernière fois</th><th>École</th><th>Profil</th><th>Écran</th><th>Erreur</th><th>Nombre</th></tr></thead>
      <tbody>${devErreurs.map(e => `<tr>
        <td style="white-space:nowrap;">${new Date(e.derniere).toLocaleString('fr-FR', {day:'2-digit', month:'2-digit', hour:'2-digit', minute:'2-digit'})}</td>
        <td>${escapeHtml(nom(e.ecoleId))}</td><td>${escapeHtml(e.role || '—')}</td><td>${escapeHtml(page(e.page))}</td>
        <td style="max-width:420px;overflow-wrap:anywhere;"><code style="font-size:12px;">${escapeHtml(e.message)}</code></td><td>${e.nombre}</td>
      </tr>`).join('')}</tbody></table></div>`}
  </div>`;
}
// Niveau d'usage d'une école, d'après ses chiffres
function etatUsage(sa){
  if(!sa) return { cls:'gray', lib:'—' };
  if(sa.joursAppel7j >= 3 && sa.elevesRelies > 0) return { cls:'green', lib:'🟢 Utilise EcoMaZ' };
  if(sa.joursAppel7j > 0 || sa.paiements30j > 0 || sa.publications > 0) return { cls:'amber', lib:'🟠 Démarre — à accompagner' };
  return { cls:'red', lib:'🔴 N’utilise pas encore' };
}
function renderSanteEcoles(){
  const lignes = devEcoles.map(e => ({ e, sa: devSante[e.id] })).filter(x => x.sa);
  if(!lignes.length) return '';
  const tot = k => lignes.reduce((t, x) => t + (x.sa[k] || 0), 0);
  const pct = (a, b) => b ? Math.round(100 * a / b) + ' %' : '—';
  return `<div class="panel">
    <div class="panel-head"><div><h2>📈 Santé des écoles</h2><div class="sub">Usage réel de chaque école — uniquement des chiffres, aucune donnée personnelle</div></div></div>
    <div class="cards">
      <div class="card"><div class="num">${lignes.length}</div><div class="label">École(s) cliente(s)</div></div>
      <div class="card"><div class="num">${tot('elevesActifs')}</div><div class="label">Élèves gérés</div></div>
      <div class="card"><div class="num">${pct(tot('elevesRelies'), tot('elevesActifs'))}</div><div class="label">Élèves reliés à un parent</div></div>
      <div class="card"><div class="num">${lignes.filter(x => etatUsage(x.sa).cls === 'green').length}</div><div class="label">École(s) utilisant EcoMaZ chaque semaine</div></div>
      <div class="card"><div class="num">${tot('comptesEnseignants')}</div><div class="label">Enseignants inscrits dans leur application</div></div>
      <div class="card"><div class="num">${pct(tot('messagesLus30j'), tot('messagesParents30j'))}</div><div class="label">Messages lus par les parents (30 j)</div></div>
      <div class="card"><div class="num">${tot('demandesAttente')}</div><div class="label">Demandes d’accès en attente (toutes écoles)</div></div>
    </div>
    <div class="table-wrap"><table>
      <thead><tr><th>École</th><th>État</th><th>Élèves</th><th>Parents reliés</th><th>Enseignants (inscrits)</th><th>Jours d’appel (7 j)</th><th>Devoirs (30 j)</th><th>Paiements (30 j)</th><th>Messages lus (30 j)</th><th>Pré-inscriptions (30 j)</th><th>Demandes d’accès en attente</th><th>Publications</th><th>Téléphones notifiés</th><th>Dernière activité</th></tr></thead>
      <tbody>${lignes.map(({e, sa}) => { const u = etatUsage(sa); return `<tr>
        <td><strong>${escapeHtml(e.nomEcole)}</strong></td>
        <td><span class="badge ${u.cls}">${u.lib}</span></td>
        <td>${sa.elevesActifs}</td>
        <td>${sa.elevesRelies} <span class="hint">(${pct(sa.elevesRelies, sa.elevesActifs)})</span></td>
        <td>${sa.enseignants} <span class="hint">(${sa.comptesEnseignants ?? 0} inscrit(s))</span></td>
        <td>${sa.joursAppel7j} / 5</td>
        <td>${sa.devoirs30j ?? 0}</td>
        <td>${sa.paiements30j}</td>
        <td>${sa.messagesParents30j ? `${sa.messagesLus30j} / ${sa.messagesParents30j}` : '—'}</td>
        <td>${sa.preinscriptions30j ?? 0}</td>
        <td>${sa.demandesAttente ? `<span class="badge ${(sa.plusAncienneDemandeJours || 0) >= 2 ? 'red' : 'amber'}">${sa.demandesAttente}${sa.plusAncienneDemandeJours ? ' · depuis ' + sa.plusAncienneDemandeJours + ' j' : ''}</span>` : '0'}</td>
        <td>${sa.publications}</td>
        <td>${sa.telephonesAbonnes}</td>
        <td>${sa.derniereActivite ? new Date(sa.derniereActivite + 'T12:00:00').toLocaleDateString('fr-FR') : '—'}</td>
      </tr>`; }).join('')}</tbody>
    </table></div>
    <div class="hint" style="margin-top:8px;">🟢 appel fait au moins 3 jours sur 7 et parents reliés · 🟠 un début d’usage · 🔴 rien depuis une semaine : proposez une séance de prise en main. Enseignants « 0 inscrit » : l’appel et les devoirs ne peuvent pas démarrer. Demandes en attente depuis 2 jours ou plus (rouge) : rappelez à l’école de les valider.</div>
  </div>`;
}
function renderVueEcoles(){
  const terme = filtreEcoles.trim().toLowerCase();
  const filtrees = terme
    ? devEcoles.filter(e => [e.nomEcole, e.adresse, e.telephone].some(v => (v||'').toLowerCase().includes(terme)))
    : devEcoles;
  const totalPages = Math.max(1, Math.ceil(filtrees.length / TAILLE_PAGE_ECOLES));
  if(pageEcoles > totalPages) pageEcoles = totalPages;
  const debut = (pageEcoles-1) * TAILLE_PAGE_ECOLES;
  const pageActuelle = filtrees.slice(debut, debut + TAILLE_PAGE_ECOLES);

  const rows = pageActuelle.map(e=>`
    <tr>
      <td>${escapeHtml(e.nomEcole)}</td>
      <td>${escapeHtml(e.adresse||'—')}</td>
      <td>${escapeHtml(e.telephone||'—')}</td>
      <td><span class="badge ${e.actif!==false?'green':'red'}">${e.actif!==false?'Active':'Suspendue'}</span></td>
      <td>${e.accesSupportDeveloppeur ? `<span class="badge blue">🔓 Accès accordé</span>` : `<span class="hint">Aucun accès</span>`}</td>
      <td style="white-space:nowrap;">
        <button class="btn sm" onclick="ouvrirPiloterEcole('${e.id}')">🎛️ Piloter</button>
        <button class="btn secondary sm" onclick="ouvrirAbonnement('${e.id}')">💰 Abonnement</button>
        <button class="btn secondary sm" onclick="ouvrirLiensApplications('${e.id}', '${escapeHtml(e.nomEcole).replace(/'/g,"\\'")}')">📲 Applications</button>
        <button class="btn secondary sm" onclick="ouvrirModifierEcoleForm('${e.id}')">✏️ Modifier</button>
        ${e.accesSupportDeveloppeur ? `<button class="btn secondary sm" onclick="inspecterEcole('${e.id}', '${escapeHtml(e.nomEcole).replace(/'/g,"\\'")}')">🔍 Inspecter</button>` : ''}
        <button class="btn secondary sm" onclick="ouvrirConfigPaiementEnLigne('${e.id}', '${escapeHtml(e.nomEcole).replace(/'/g,"\\'")}')">💳 Mobile Money</button>
        <button class="btn secondary sm" onclick="ouvrirDoubleVerificationEcole('${e.id}', '${escapeHtml(e.nomEcole).replace(/'/g,"\\'")}')">🔐 Codes</button>
        <button class="btn secondary sm" onclick="toggleActifEcole('${e.id}', '${escapeHtml(e.nomEcole).replace(/'/g,"\\'")}', ${e.actif===false})">${e.actif!==false?'⏸️ Suspendre':'▶️ Réactiver'}</button>
        ${devSante[e.id] && devSante[e.id].elevesActifs === 0 && !e.estDemo ? `<button class="btn secondary sm" onclick="preparerEcoleDemo('${e.id}', '${escapeHtml(e.nomEcole).replace(/'/g,"\\'")}')">🎭 En faire une école démo</button>` : ''}
        ${e.estDemo ? '<span class="badge amber">🎭 Démo (données fictives)</span>' : ''}
        <button class="btn danger sm" onclick="confirmerSupprimerEcole('${e.id}', '${escapeHtml(e.nomEcole).replace(/'/g,"\\'")}')">🗑️ Supprimer</button>
      </td>
    </tr>`).join('');

  const pagination = totalPages>1 ? `
    <div style="display:flex;gap:10px;align-items:center;justify-content:center;margin-top:14px;">
      <button class="btn secondary sm" ${pageEcoles<=1?'disabled':''} onclick="changerPageEcoles(${pageEcoles-1})">◀ Précédent</button>
      <span class="hint">Page ${pageEcoles} / ${totalPages}</span>
      <button class="btn secondary sm" ${pageEcoles>=totalPages?'disabled':''} onclick="changerPageEcoles(${pageEcoles+1})">Suivant ▶</button>
    </div>` : '';

  $('#viewContainer').innerHTML = `
  <div class="view active">
    ${barreOnglets()}
    ${renderSanteEcoles()}
    <div class="panel">
      <div class="panel-head">
        <div><h2>🏫 Écoles clientes</h2><div class="sub">${filtrees.length} école(s)${terme ? ` sur ${devEcoles.length} au total` : ''}</div></div>
        <div style="display:flex;gap:10px;flex-wrap:wrap;">
          <button class="btn secondary" onclick="voirJournalConsoleDev()">📜 Journal d'audit</button>
          <button class="btn" onclick="openCreerEcoleForm()">+ Nouvelle école cliente</button>
        </div>
      </div>
      <div class="filters" style="margin-bottom:14px;">
        <input type="text" id="rechercheEcoles" placeholder="Rechercher (nom, adresse, téléphone)…" aria-label="Rechercher une école" value="${escapeHtml(filtreEcoles)}" oninput="filtrerEcoles(this.value)" style="width:100%;max-width:420px;">
      </div>
      <div class="table-wrap"><table>
        <thead><tr><th>École</th><th>Adresse</th><th>Téléphone</th><th>Statut</th><th>Accès support</th><th>Actions</th></tr></thead>
        <tbody>${rows || `<tr><td colspan="6" class="hint">${terme ? 'Aucune école ne correspond à la recherche.' : 'Aucune école pour le moment.'}</td></tr>`}</tbody>
      </table></div>
      ${pagination}
    </div>
    <div class="panel">
      <div class="panel-head"><div><h2>🔒 Comment c'est sécurisé</h2></div></div>
      <div class="hint" style="line-height:1.7;">
        • La création d'une école crée en même temps son premier compte Direction, en une seule opération sécurisée côté serveur — aucune école ne peut exister sans compte pour s'y connecter, et aucune autre voie ne permet d'en créer.<br>
        • Ce compte développeur n'a accès à aucune donnée d'élève, de note ou de comptabilité d'une école, sauf si CETTE école a explicitement activé "Accès technique développeur" depuis ses Paramètres — et l'accès reste alors en lecture seule.<br>
        • Suspendre une école bloque immédiatement la connexion de tout son personnel, de ses parents et de son portier, sans toucher à ses données.<br>
        • Supprimer une école efface définitivement ses données et ses comptes de connexion (personnel, parents, portier, y compris les comptes Google en attente de validation) — irréversible, demande une confirmation explicite.<br>
        • Les parents et le portier créent eux-mêmes leur accès avec Google, mais n'obtiennent aucune donnée tant que la direction de l'école n'a pas approuvé leur demande.<br>
        • Cette console est une application séparée du site utilisé par les écoles clientes — son code n'existe pas dans les fichiers qui leur sont livrés.
      </div>
    </div>
  </div>`;
}

/* ---------------------------------------------------------------------
   APPLICATIONS D'UNE ÉCOLE — adresses et noms officiels des 3 applications
   (personnel, parents, portier). Les parents et le portier s'inscrivent
   eux-mêmes avec Google ; la direction de l'école valide leurs demandes.
   --------------------------------------------------------------------- */
const URL_APPLICATION_ECOLES = 'https://vehizohjunior.github.io/ecomaz-app/';
function copierLien(lien){
  (navigator.clipboard ? navigator.clipboard.writeText(lien) : Promise.reject()).then(
    ()=>toast('Lien copié ✅'),
    ()=>{ window.prompt('Copiez ce lien :', lien); }
  );
}
// Message WhatsApp prêt à envoyer : le lien + comment installer l'application
function messageInstallation(nomApp, lien, page){
  return `Bonjour, voici l'application ${nomApp} :\n${lien}\n\n`
    + (page === 'index.html'
      ? `Ouvrez ce lien dans Chrome (Android) ou Safari (iPhone), connectez-vous avec vos identifiants, puis touchez « Installer l'application » (sur iPhone : Partager → Sur l'écran d'accueil).`
      : page === 'enseignant.html'
        ? `Ouvrez ce lien dans Chrome (Android) ou Safari (iPhone), touchez « Continuer avec Google », écrivez votre nom et cochez votre ou vos classes. La direction validera votre inscription.`
        : `Pour l'installer : ouvrez ce lien dans Chrome (Android) ou Safari (iPhone), puis touchez « Installer l'application sur ce téléphone » (sur iPhone : Partager → Sur l'écran d'accueil). Connectez-vous ensuite avec Google : l'école validera votre accès.`);
}
function basculerQr(id, lien){
  const zone = document.getElementById(id);
  if(!zone) return;
  if(zone.innerHTML){ zone.innerHTML = ''; return; }
  try{ const qr = qrcode(0, 'M'); qr.addData(lien); qr.make(); zone.innerHTML = `<div style="max-width:220px;margin:8px 0;background:#fff;padding:6px;border-radius:8px;">${qr.createSvgTag({ cellSize:5, margin:2, scalable:true })}</div>`; }
  catch(_e){ zone.textContent = 'QR code indisponible.'; }
}
// Double vérification d'une école : qui est protégé, et réinitialisation en
// cas de téléphone perdu (schema.sql section 82 — motif obligatoire, inscrit
// au journal d'audit par la base elle-même).
async function ouvrirDoubleVerificationEcole(ecoleId, nomEcole){
  openModal(`🔐 Double vérification — ${nomEcole}`, '<div class="hint">Chargement…</div>');
  try{
    const { data, error } = await sb.rpc('comptes_double_verification', { p_ecole: ecoleId });
    if(error) throw error;
    const lignes = data || [];
    $('#modalBody').innerHTML = `
      <p class="hint" style="margin-top:0;">Un compte protégé demande un code à 6 chiffres à chaque connexion. Si la personne a perdu son téléphone, <strong>vérifiez d’abord son identité</strong> (appel, visite), puis réinitialisez : elle se reconnecte avec son mot de passe et réactive la protection.</p>
      ${!lignes.length ? '<div class="hint">Aucun compte du personnel.</div>' : `<div class="table-wrap"><table>
        <thead><tr><th>Compte</th><th>Profil</th><th>Double vérification</th><th></th></tr></thead>
        <tbody>${lignes.map(l => `<tr><td>${escapeHtml(l.nom || '—')}</td><td>${escapeHtml(l.role)}</td>
          <td>${l.protege ? '<span class="badge green">🔐 activée</span>' : '<span class="badge">non activée</span>'}</td>
          <td>${l.protege ? `<button class="btn danger sm" onclick="reinitialiserDoubleVerification('${l.user_id}', '${escapeHtml(l.nom || '').replace(/'/g, "\\'")}', '${ecoleId}', '${escapeHtml(nomEcole).replace(/'/g, "\\'")}')">Réinitialiser</button>` : ''}</td></tr>`).join('')}</tbody></table></div>`}
      <div class="form-actions"><button class="btn secondary" onclick="closeModal()">Fermer</button></div>`;
  }catch(e){ $('#modalBody').innerHTML = `<div class="hint">Erreur : ${escapeHtml(e.message)}</div>`; }
}
async function reinitialiserDoubleVerification(userId, nom, ecoleId, nomEcole){
  const motif = prompt(`Réinitialiser la double vérification de « ${nom} » ?\n\nIndiquez le motif et comment l'identité a été vérifiée (inscrit au journal d'audit) :`, 'Téléphone perdu — identité vérifiée par ');
  if(motif === null) return;
  try{
    const { data, error } = await sb.rpc('reinitialiser_double_verification', { p_user: userId, p_motif: motif });
    if(error) throw error;
    alert(`✅ Double vérification réinitialisée (${data} code supprimé). La personne se reconnecte avec son mot de passe, puis réactive la protection dans « 🔐 Sécurité du compte ».`);
    ouvrirDoubleVerificationEcole(ecoleId, nomEcole);
  }catch(e){ alert('Refusé : ' + e.message); }
}
// Transforme une école NEUVE (aucun élève) en école de démonstration remplie
// de données fictives (schema.sql section 75). Refusé par la base pour toute
// école qui a déjà des élèves.
async function preparerEcoleDemo(ecoleId, nomEcole){
  const saisie = prompt(`« ${nomEcole} » va devenir une ÉCOLE DE DÉMONSTRATION : 72 élèves, 9 classes, 9 enseignants, notes, présences et paiements FICTIFS seront créés, avec un bandeau « démonstration » dans l'application.\n\nÀ n'utiliser que pour une école créée exprès pour vos présentations. Tapez DEMO pour confirmer :`);
  if(saisie === null) return;
  if(saisie.trim().toUpperCase() !== 'DEMO') return alert('Confirmation incorrecte : rien n’a été fait.');
  try{
    const { data, error } = await sb.rpc('preparer_ecole_demo', { p_ecole: ecoleId });
    if(error) throw error;
    alert('✅ ' + data + '. Connectez-vous à cette école avec le compte direction choisi à sa création pour la présenter.');
    location.reload();
  }catch(e){ alert('Refusé : ' + e.message); }
}
function ouvrirLiensApplications(ecoleId, nomEcole, justeCreee){
  const e = devEcoles.find(x=>x.id===ecoleId);
  const bloc = (icone, nomApp, page, desc) => {
    const lien = URL_APPLICATION_ECOLES + page + (page === 'index.html' ? '' : '?ecole=' + encodeURIComponent(ecoleId));
    const idQr = 'qr-' + page.replace('.html', '');
    return `<div style="margin-bottom:16px;">
      <strong>${icone} ${escapeHtml(nomApp)}</strong>
      <div class="hint" style="margin:4px 0 6px;">${desc}</div>
      <input type="text" readonly value="${escapeHtml(lien)}" onfocus="this.select()" style="width:100%;margin-bottom:6px;">
      <a class="btn sm" href="https://wa.me/?text=${encodeURIComponent(messageInstallation(nomApp, lien, page))}" target="_blank" rel="noopener">📲 Envoyer par WhatsApp</a>
      <button class="btn secondary sm" onclick="copierLien('${escapeHtml(lien)}')">📋 Copier le lien</button>
      <button class="btn secondary sm" onclick="basculerQr('${idQr}', '${escapeHtml(lien)}')">QR code</button>
      <a class="btn secondary sm" href="${escapeHtml(lien)}" target="_blank" rel="noopener">Ouvrir</a>
      <div id="${idQr}"></div>
    </div>`;
  };
  openModal(`📲 Applications — ${nomEcole}`, `
    ${justeCreee ? `<div class="section-note">✅ <strong>${escapeHtml(nomEcole)}</strong> est créée. Ses quatre applications sont déjà en service et installables : il suffit d'envoyer les liens ci-dessous (la direction se connecte avec l'e-mail et le mot de passe saisis à la création).</div>` : ''}
    ${e && e.actif === false ? '<div class="section-note">⏸️ Cette école est suspendue : personne ne peut s\'y connecter tant qu\'elle n\'est pas réactivée.</div>' : ''}
    ${bloc('🏫', 'EcoMaZ-' + nomEcole, 'index.html', 'Personnel (enseignants, secrétariat, direction, fondation).')}
    ${bloc('👪', "EcoMaZ-PARENTS D'ELEVES " + nomEcole, 'parent.html', "Parents : connexion avec Google, puis validation de la demande par la direction de l'école (qui lie le parent à son enfant).")}
    ${bloc('👩‍🏫', 'EcoMaZ-ENSEIGNANTS ' + nomEcole, 'enseignant.html', "Enseignants : connexion avec Google, ils écrivent leur nom et cochent leurs classes ; la direction valide. Chacun ne voit que ses classes.")}
    ${bloc('🚪', 'EcoMaZ-PORTIER ' + nomEcole, 'portier.html', "Portier : connexion avec Google, puis validation par la direction. Ses signalements arrivent chez les enseignants.")}
    ${(() => { const lien = URL_APPLICATION_ECOLES + 'preinscription.html?ecole=' + encodeURIComponent(ecoleId);
      const msg = `📝 Pré-inscriptions ouvertes à ${nomEcole} ! Remplissez le formulaire en ligne, l'école vous rappelle : ${lien}`;
      return `<div style="margin-bottom:16px;"><strong>📝 Pré-inscription en ligne (familles, sans compte)</strong>
      <div class="hint" style="margin:4px 0 6px;">Page publique à partager (WhatsApp, Facebook) : les demandes arrivent dans Élèves & Inscriptions de l'école.</div>
      <input type="text" readonly value="${escapeHtml(lien)}" onfocus="this.select()" style="width:100%;margin-bottom:6px;">
      <a class="btn sm" href="https://wa.me/?text=${encodeURIComponent(msg)}" target="_blank" rel="noopener">📲 Envoyer par WhatsApp</a>
      <button class="btn secondary sm" onclick="copierLien('${escapeHtml(lien)}')">📋 Copier le lien</button>
      <button class="btn secondary sm" onclick="basculerQr('qr-preinscription', '${escapeHtml(lien)}')">QR code</button>
      <a class="btn secondary sm" href="${escapeHtml(lien)}" target="_blank" rel="noopener">Ouvrir</a>
      <div id="qr-preinscription"></div></div>`; })()}
    <div class="hint" style="line-height:1.6;">Installation : ouvrir le lien dans Chrome (Android) ou Safari (iPhone) puis « 📲 Installer l'application sur ce téléphone », ou Partager → Sur l'écran d'accueil (iPhone). Le message WhatsApp contient déjà ces explications. Les demandes d'accès sont visibles par la direction de l'école dans Paramètres → Demandes d'accès — pas depuis cette console.</div>
    <div class="form-actions"><button type="button" class="btn secondary" onclick="closeModal()">Fermer</button></div>`);
}

/* ---------------------------------------------------------------------
   INSPECTION (lecture seule) — uniquement si l'école a accordé l'accès
   --------------------------------------------------------------------- */
async function inspecterEcole(ecoleId, nomEcole){
  openModal(`🔍 ${nomEcole} — vue technique (lecture seule)`, `<div class="hint">Chargement…</div>`);
  try{
    const compter = async (table) => {
      const { count, error } = await sb.from(table).select('id', { count:'exact', head:true }).eq('ecole_id', ecoleId);
      if(error) throw error;
      return count ?? 0;
    };
    const [nbEleves, nbEnseignants, nbClasses, { data: eleves }, { data: enseignants }] = await Promise.all([
      compter('eleves'), compter('enseignants'), compter('classes'),
      sb.from('eleves').select('nom, prenom, classe_id, statut').eq('ecole_id', ecoleId).order('nom').limit(200),
      sb.from('enseignants').select('nom, prenom').eq('ecole_id', ecoleId).order('nom').limit(200),
    ]);
    const lignesEleves = (eleves||[]).map(e=>`<tr><td>${escapeHtml(e.prenom||'')} ${escapeHtml(e.nom||'')}</td><td>${escapeHtml(e.classe_id||'—')}</td><td>${escapeHtml(e.statut||'—')}</td></tr>`).join('');
    const lignesEns = (enseignants||[]).map(e=>`<tr><td>${escapeHtml(e.prenom||'')} ${escapeHtml(e.nom||'')}</td></tr>`).join('');
    openModal(`🔍 ${nomEcole} — vue technique (lecture seule)`, `
      <div class="hint" style="margin-bottom:14px;">Vue en lecture seule à but de dépannage — rien n'est modifiable ici. Accès accordé volontairement par l'école, révocable à tout moment depuis ses Paramètres.</div>
      <div class="grid-2" style="margin-bottom:16px;">
        <div class="hint"><strong>${nbEleves}</strong> élève(s)</div>
        <div class="hint"><strong>${nbEnseignants}</strong> enseignant(s)</div>
        <div class="hint"><strong>${nbClasses}</strong> classe(s)</div>
      </div>
      <div style="max-height:220px;overflow:auto;margin-bottom:16px;">
        <div class="hint" style="margin-bottom:6px;"><strong>Élèves</strong></div>
        <table><thead><tr><th>Nom</th><th>Classe</th><th>Statut</th></tr></thead><tbody>${lignesEleves || '<tr><td colspan="3" class="hint">Aucun</td></tr>'}</tbody></table>
      </div>
      <div style="max-height:220px;overflow:auto;">
        <div class="hint" style="margin-bottom:6px;"><strong>Enseignants</strong></div>
        <table><thead><tr><th>Nom</th></tr></thead><tbody>${lignesEns || '<tr><td class="hint">Aucun</td></tr>'}</tbody></table>
      </div>
      <div class="form-actions"><button type="button" class="btn secondary" onclick="closeModal()">Fermer</button></div>`);
  }catch(e){
    openModal('Erreur', `<div class="pin-error" style="display:block;">Impossible de charger : ${escapeHtml(e.message)}</div>`);
  }
}

/* ---------------------------------------------------------------------
   JOURNAL D'AUDIT — trace chaque action du développeur (création,
   suspension, réactivation, suppression d'école, configuration du
   paiement en ligne). Immuable côté base (voir schema.sql section 30).
   --------------------------------------------------------------------- */
const LABELS_ACTION_JOURNAL_DEV = {
  creation_ecole: '🆕 Création école', suppression_ecole: '🗑️ Suppression école',
  suspension_ecole: '⏸️ Suspension école', reactivation_ecole: '▶️ Réactivation école',
  modification_ecole: '✏️ Modification infos école',
  reglage_a_distance: '🎛️ Réglage à distance', ajout_compte_ecole: '👤 Compte ajouté', lien_mot_de_passe: '✉️ Lien de nouveau mot de passe',
  message_direction: '📣 Message à la direction', contrat_abonnement: '📄 Contrat d’abonnement', paiement_abonnement: '💰 Paiement d’abonnement',
  configuration_paiement_en_ligne: '💳 Config. paiement en ligne',
};
async function voirJournalConsoleDev(){
  openModal("📜 Journal d'audit", `<div class="hint">Chargement…</div>`);
  try{
    const { data, error } = await sb.from('journal_console_dev').select('*').order('created_at', {ascending:false}).limit(200);
    if(error) throw error;
    const lignes = (data||[]).map(j=>`<tr>
      <td>${new Date(j.created_at).toLocaleString('fr-FR')}</td>
      <td>${escapeHtml(LABELS_ACTION_JOURNAL_DEV[j.action] || j.action)}</td>
      <td>${escapeHtml(j.ecole_nom || '—')}</td>
      <td>${escapeHtml(j.auteur_nom || '—')}</td>
    </tr>`).join('');
    openModal("📜 Journal d'audit", `
      <div class="hint" style="margin-bottom:12px;">Historique en lecture seule, immuable — ${(data||[]).length} entrée(s) les plus récentes.</div>
      <div style="max-height:420px;overflow:auto;">
        <table><thead><tr><th>Date</th><th>Action</th><th>École</th><th>Par</th></tr></thead>
        <tbody>${lignes || `<tr><td colspan="4" class="hint">Aucune action journalisée pour l'instant.</td></tr>`}</tbody></table>
      </div>
      <div class="form-actions"><button type="button" class="btn secondary" onclick="closeModal()">Fermer</button></div>`);
  }catch(e){
    openModal('Erreur', `<div class="pin-error" style="display:block;">Impossible de charger : ${escapeHtml(e.message)}</div>`);
  }
}

/* ---------------------------------------------------------------------
   MODIFIER LES INFOS D'UNE ÉCOLE — nom, adresse, téléphone (une faute de
   frappe à la création ne devait plus rester bloquée sans intervention
   technique directe en base).
   --------------------------------------------------------------------- */
function ouvrirModifierEcoleForm(ecoleId){
  const e = devEcoles.find(x=>x.id===ecoleId);
  if(!e) return;
  openModal(`Modifier — ${e.nomEcole}`, `
    <form onsubmit="return handleModifierEcole(event, '${ecoleId}')">
      <div class="form-grid">
        <div class="field span2"><label>Nom de l'école</label><input name="nomEcole" required value="${escapeHtml(e.nomEcole)}"></div>
        <div class="field span2"><label>Adresse</label><input name="adresse" value="${escapeHtml(e.adresse||'')}"></div>
        <div class="field"><label>Téléphone</label><input name="telephone" value="${escapeHtml(e.telephone||'')}"></div>
      </div>
      <div class="pin-error" id="modifierEcoleError"></div>
      <div class="form-actions">
        <button type="button" class="btn secondary" onclick="closeModal()">Annuler</button>
        <button type="submit" class="btn">Enregistrer</button>
      </div>
    </form>`);
}
async function handleModifierEcole(ev, ecoleId){
  ev.preventDefault();
  const fd = new FormData(ev.target);
  const avant = devEcoles.find(x=>x.id===ecoleId);
  const patch = { nom_ecole: fd.get('nomEcole').trim(), adresse: fd.get('adresse').trim(), telephone: fd.get('telephone').trim() };
  try{
    const { error } = await sb.from('ecoles').update(patch).eq('id', ecoleId);
    if(error) throw error;
    await sb.from('journal_console_dev').insert({
      action: 'modification_ecole', ecole_id: ecoleId, ecole_nom: patch.nom_ecole,
      details: { avant: { nomEcole: avant?.nomEcole, adresse: avant?.adresse, telephone: avant?.telephone }, apres: patch },
      auteur_id: session.userId, auteur_nom: session.nomComplet || '',
    });
    closeModal();
    toast('École modifiée');
    await renderConsole();
  }catch(e){
    const el = $('#modifierEcoleError');
    if(el) el.textContent = 'Erreur : ' + e.message;
  }
  return false;
}

/* ---------------------------------------------------------------------
   PAIEMENT EN LIGNE MOBILE MONEY — configuration par école, réservée à
   ce compte développeur (jugée trop technique pour Direction/Fondation,
   décision du 2026-09-24). Les identifiants transitent uniquement via la
   fonction serveur configurer-paiement-en-ligne, jamais réaffichés une
   fois enregistrés — seul un indicateur "déjà configuré" est renvoyé.
   --------------------------------------------------------------------- */
const CHAMPS_IDENTIFIANTS_PRESTATAIRE = {
  cinetpay: [{cle:'apiKey', label:'API Key'}, {cle:'siteId', label:'Site ID'}],
  paydunya: [{cle:'masterKey', label:'Master Key'}, {cle:'privateKey', label:'Private Key'}, {cle:'token', label:'Token'}],
};

async function ouvrirConfigPaiementEnLigne(ecoleId, nomEcole){
  openModal(`💳 Paiement en ligne — ${nomEcole}`, `<div class="hint">Chargement…</div>`);
  try{
    const { data, error } = await sb.functions.invoke('configurer-paiement-en-ligne', { body: { ecoleId } });
    if(error) throw new Error(await messageErreurFonction(error));
    if(!data?.ok) throw new Error(data?.error || 'Échec du chargement');
    renderFormPaiementEnLigne(ecoleId, nomEcole, data);
  }catch(e){
    openModal('Erreur', `<div class="pin-error" style="display:block;">Impossible de charger : ${escapeHtml(e.message)}</div>`);
  }
}

function renderFormPaiementEnLigne(ecoleId, nomEcole, etat){
  const champsIdent = CHAMPS_IDENTIFIANTS_PRESTATAIRE[etat.prestataire] || [];
  openModal(`💳 Paiement en ligne — ${nomEcole}`, `
    <div class="hint" style="margin-bottom:12px;">Les identifiants ne sont jamais réaffichés une fois enregistrés — seul un statut "déjà configuré" est indiqué.</div>
    <form onsubmit="return handleSavePaiementEnLigneDev(event, '${ecoleId}', '${nomEcole.replace(/'/g,"\\'")}')">
      <div class="form-grid">
        <div class="field"><label>Activer ?</label>
          <select name="actif">
            <option value="non" ${!etat.actif?'selected':''}>Non</option>
            <option value="oui" ${etat.actif?'selected':''}>Oui</option>
          </select>
        </div>
        <div class="field"><label>Prestataire</label>
          <select name="prestataire" id="selectPrestataireDev" onchange="rafraichirChampsIdentifiantsDev(this.value)">
            <option value="" ${!etat.prestataire?'selected':''}>— Choisir —</option>
            <option value="cinetpay" ${etat.prestataire==='cinetpay'?'selected':''}>CinetPay</option>
            <option value="paydunya" ${etat.prestataire==='paydunya'?'selected':''}>PayDunya</option>
          </select>
        </div>
        <div id="champsIdentDev" class="field span2">
          <div class="form-grid">
            ${champsIdent.map(f=>`<div class="field"><label>${f.label}</label><input type="text" name="ident_${f.cle}" placeholder="${etat.champsConfigures?.[f.cle] ? 'déjà enregistré — laisser vide pour ne pas changer' : 'Coller la valeur'}" autocomplete="off" spellcheck="false"></div>`).join('')}
          </div>
        </div>
      </div>
      <div class="form-actions">
        <button type="button" class="btn secondary" onclick="closeModal()">Fermer</button>
        <button type="submit" class="btn">Enregistrer</button>
      </div>
    </form>`);
}

function rafraichirChampsIdentifiantsDev(prestataire){
  const champs = CHAMPS_IDENTIFIANTS_PRESTATAIRE[prestataire] || [];
  document.getElementById('champsIdentDev').innerHTML = `
    <div class="form-grid">
      ${champs.map(f=>`<div class="field"><label>${f.label}</label><input type="text" name="ident_${f.cle}" placeholder="Coller la valeur" autocomplete="off" spellcheck="false"></div>`).join('')}
    </div>`;
}

async function handleSavePaiementEnLigneDev(ev, ecoleId, nomEcole){
  ev.preventDefault();
  const fd = new FormData(ev.target);
  const actif = fd.get('actif')==='oui';
  const prestataire = fd.get('prestataire') || '';
  const champs = CHAMPS_IDENTIFIANTS_PRESTATAIRE[prestataire] || [];
  const identifiants = {};
  champs.forEach(f=>{ const v = (fd.get(`ident_${f.cle}`)||'').trim(); if(v) identifiants[f.cle] = v; });
  try{
    const { data, error } = await sb.functions.invoke('configurer-paiement-en-ligne', { body: { ecoleId, actif, prestataire, identifiants } });
    if(error) throw new Error(await messageErreurFonction(error));
    if(!data?.ok) throw new Error(data?.error || 'Échec de l\'enregistrement');
    toast('Paiement en ligne mis à jour pour ' + nomEcole);
    renderFormPaiementEnLigne(ecoleId, nomEcole, data);
  }catch(e){ toast('Erreur : ' + e.message); }
  return false;
}

function genererMotDePasseRobuste(){
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789!@#$%';
  const octets = new Uint32Array(14);
  crypto.getRandomValues(octets);
  const mdp = Array.from(octets, o => alphabet[o % alphabet.length]).join('');
  const champ = document.getElementById('champMotDePasseEcole');
  if(champ){ champ.type = 'text'; champ.value = mdp; }
}

function openCreerEcoleForm(){
  openModal('Nouvelle école cliente', `
    <form id="formCreerEcole" onsubmit="return handleCreerEcole(event)">
      <div class="form-grid">
        <div class="field span2"><label>Nom de l'école</label><input name="nomEcole" required></div>
        <div class="field span2"><label>Adresse</label><input name="adresse"></div>
        <div class="field"><label>Téléphone</label><input name="telephone"></div>
      </div>
      <div class="hint" style="margin:14px 0;">Premier compte de connexion (Direction) :</div>
      <div class="form-grid">
        <div class="field span2"><label>Nom du directeur / de la directrice</label><input name="directeurNom" required></div>
        <div class="field span2"><label>Email de connexion</label><input type="email" name="directeurEmail" required></div>
        <div class="field span2">
          <label>Mot de passe initial</label>
          <div style="display:flex;gap:8px;">
            <input type="text" id="champMotDePasseEcole" name="directeurMotDePasse" required minlength="8" placeholder="Au moins 8 caractères — ou génère-en un robuste" style="flex:1;">
            <button type="button" class="btn secondary sm" onclick="genererMotDePasseRobuste()">✨ Générer</button>
          </div>
          <div class="hint" style="margin-top:6px;">Transmets ce mot de passe au directeur de façon sûre (jamais par une voie publique).</div>
        </div>
      </div>
      <div class="pin-error" id="creerEcoleError"></div>
      <div class="form-actions">
        <button type="button" class="btn secondary" onclick="closeModal()">Annuler</button>
        <button type="submit" class="btn" id="btnCreerEcole">Créer l'école</button>
      </div>
    </form>`);
}

async function handleCreerEcole(ev){
  ev.preventDefault();
  const fd = new FormData(ev.target);
  const btn = $('#btnCreerEcole');
  btn.disabled = true; btn.classList.add('is-loading');
  try{
    const { data, error } = await sb.functions.invoke('creer-ecole-cliente', {
      body: {
        nomEcole: fd.get('nomEcole').trim(),
        adresse: fd.get('adresse').trim(),
        telephone: fd.get('telephone').trim(),
        directeurNom: fd.get('directeurNom').trim(),
        directeurEmail: fd.get('directeurEmail').trim(),
        directeurMotDePasse: fd.get('directeurMotDePasse'),
      }
    });
    if(error) throw new Error(await messageErreurFonction(error));
    if(!data?.ok) throw new Error(data?.error || 'Échec de la création');
    closeModal();
    toast('École créée avec succès');
    await renderConsole();
    // Les applications Parents et Portier fonctionnent aussitôt pour la nouvelle
    // école (aucun réglage) : on affiche directement leurs liens prêts à envoyer.
    ouvrirLiensApplications(data.ecoleId, fd.get('nomEcole').trim(), true);
  }catch(e){
    const el = $('#creerEcoleError');
    if(el) el.textContent = 'Erreur : ' + e.message;
    btn.disabled = false; btn.classList.remove('is-loading');
  }
  return false;
}

function toggleActifEcole(ecoleId, nomEcole, nouveauStatut){
  const message = nouveauStatut
    ? `Le personnel, les parents et le portier de « ${escapeHtml(nomEcole)} » pourront de nouveau se connecter.`
    : `Le personnel, les parents et le portier de « ${escapeHtml(nomEcole)} » seront immédiatement bloqués à la connexion, sans toucher à leurs données. Vous pourrez réactiver l'école à tout moment.`;
  openModal(nouveauStatut ? "Réactiver l'école ?" : "Suspendre l'école ?", `
    <div class="${nouveauStatut ? 'section-note' : 'pin-error'}" style="display:block;margin-bottom:12px;">${message}</div>
    <div class="form-actions">
      <button type="button" class="btn secondary" onclick="closeModal()">Annuler</button>
      <button type="button" class="btn ${nouveauStatut ? '' : 'danger'}" id="btnConfirmerStatut" onclick="executerToggleActifEcole('${ecoleId}', '${nomEcole.replace(/'/g,"\\'")}', ${nouveauStatut})">${nouveauStatut ? '▶️ Réactiver' : '⏸️ Suspendre'}</button>
    </div>`);
}

async function executerToggleActifEcole(ecoleId, nomEcole, nouveauStatut){
  const btn = $('#btnConfirmerStatut');
  if(btn){ btn.disabled = true; btn.classList.add('is-loading'); }
  try{
    const { error } = await sb.from('ecoles').update({ actif: nouveauStatut }).eq('id', ecoleId);
    if(error) throw error;
    await sb.from('journal_console_dev').insert({
      action: nouveauStatut ? 'reactivation_ecole' : 'suspension_ecole',
      ecole_id: ecoleId, ecole_nom: nomEcole,
      auteur_id: session.userId, auteur_nom: session.nomComplet || '',
    });
    closeModal();
    toast(nouveauStatut ? 'École réactivée' : 'École suspendue');
    await renderConsole();
  }catch(e){
    if(btn){ btn.disabled = false; btn.classList.remove('is-loading'); }
    toast('Erreur : ' + e.message);
  }
}

function confirmerSupprimerEcole(ecoleId, nomEcole){
  openModal('Supprimer définitivement cette école', `
    <div class="pin-error" style="display:block;margin-bottom:12px;">
      ⚠️ Cette action est <strong>irréversible</strong>. Toutes les données de
      « ${escapeHtml(nomEcole)} » (élèves, notes, comptabilité, comptes de
      connexion...) seront effacées définitivement.
    </div>
    <div class="field">
      <label>Pour confirmer, tape exactement le nom de l'école :</label>
      <input type="text" id="confirmNomEcole" autocomplete="off" autocapitalize="off" spellcheck="false" oninput="document.getElementById('btnConfirmerSuppression').disabled = this.value.trim() !== document.getElementById('btnConfirmerSuppression').dataset.nom">
    </div>
    <div class="form-actions">
      <button type="button" class="btn secondary" onclick="closeModal()">Annuler</button>
      <button type="button" class="btn danger" id="btnConfirmerSuppression" disabled data-nom="${escapeHtml(nomEcole)}" onclick="handleSupprimerEcole('${ecoleId}', '${nomEcole.replace(/'/g,"\\'")}')">Supprimer définitivement</button>
    </div>`);
}

async function handleSupprimerEcole(ecoleId, nomEcole){
  const saisie = $('#confirmNomEcole').value.trim();
  if(saisie !== nomEcole){
    toast('Le nom saisi ne correspond pas — suppression annulée.');
    return;
  }
  const btn = $('#btnConfirmerSuppression');
  btn.disabled = true; btn.classList.add('is-loading');
  try{
    const { data, error } = await sb.functions.invoke('supprimer-ecole-cliente', { body: { ecoleId } });
    if(error) throw new Error(await messageErreurFonction(error));
    if(!data?.ok) throw new Error(data?.error || 'Échec de la suppression');
    closeModal();
    toast('École supprimée définitivement');
    await renderConsole();
  }catch(e){
    toast('Erreur : ' + e.message);
    btn.disabled = false; btn.classList.remove('is-loading');
  }
}

/* ---------------------------------------------------------------------
   SURVEILLANCE TECHNIQUE — journalise automatiquement les erreurs
   JavaScript non gérées dans "erreurs_client" (même mécanisme que le
   site client), pour être informé d'un bug dans la console elle-même.
   --------------------------------------------------------------------- */
let __nbErreursJournalisees = 0;
async function journaliserErreurClient(message, pile){
  if(__nbErreursJournalisees >= 20) return;
  __nbErreursJournalisees++;
  try{
    await sb.from('erreurs_client').insert({
      ecole_id: null, role: session?.role || 'developpeur',
      message: String(message || '').slice(0, 2000),
      pile: String(pile || '').slice(0, 4000),
      page: window.location.href, user_agent: navigator.userAgent,
    });
  }catch(_e){ /* best-effort */ }
}
window.addEventListener('error', (ev) => { journaliserErreurClient(ev.message, ev.error?.stack); });
window.addEventListener('unhandledrejection', (ev) => { journaliserErreurClient('Promise rejetée : ' + (ev.reason?.message || ev.reason), ev.reason?.stack); });

/* ---------------------------------------------------------------------
   INSTALLATION DE L'APPLICATION (PWA) — 01/12/2026
   Le bouton « Télécharger l'application » est toujours visible (écran de
   connexion et barre du haut), sauf quand la console est déjà installée.
   Chrome / Edge Android et ordinateur : la fenêtre d'installation s'ouvre.
   iPhone, ou navigateur sans invite : la marche à suivre s'affiche.
   --------------------------------------------------------------------- */
let deferredInstallPrompt = null;
function consoleInstallee(){
  try{ return window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true; }catch(_e){ return false; }
}
function majBoutonsInstallation(){
  const cache = consoleInstallee();
  document.querySelectorAll('#btnInstallApp, .btn-install-login, .hint-install').forEach(b => { b.style.display = cache ? 'none' : ''; });
}
function aideInstallationConsole(){
  const ua = navigator.userAgent || '';
  const iphone = /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/.test(ua) && 'ontouchend' in document);
  const android = /Android/i.test(ua);
  const edge = /Edg\//.test(ua);
  if(iphone) return `<ol class="etapes-install"><li>Ouvrez ce lien dans <strong>Safari</strong>.</li><li>Touchez le bouton <strong>Partager</strong> (carré avec une flèche vers le haut).</li><li>Touchez <strong>« Sur l’écran d’accueil »</strong>, puis <strong>Ajouter</strong>.</li><li>L’icône <strong>ConsoDevEcoMaZ</strong> apparaît sur l’écran d’accueil.</li></ol>`;
  if(android) return `<ol class="etapes-install"><li>Ouvrez ce lien dans <strong>Chrome</strong>.</li><li>Touchez les <strong>3 points ⋮</strong> en haut à droite.</li><li>Touchez <strong>« Installer l’application »</strong> (ou « Ajouter à l’écran d’accueil »), puis <strong>Installer</strong>.</li><li>L’icône <strong>ConsoDevEcoMaZ</strong> apparaît avec vos applications.</li></ol>`;
  return `<ol class="etapes-install"><li>Ouvrez ce lien dans <strong>${edge ? 'Edge' : 'Chrome'}</strong>.</li><li>Dans la barre d’adresse, à droite, cliquez sur l’icône <strong>Installer</strong> (un petit écran avec une flèche ⤓ ou un ⊕).</li><li>Sinon : menu <strong>${edge ? '… → Applications → Installer ce site en tant qu’application' : '⋮ → Caster, enregistrer et partager → Installer la page en tant qu’application'}</strong>.</li><li>Cliquez sur <strong>Installer</strong> : ConsoDevEcoMaZ s’ouvre dans sa propre fenêtre et apparaît dans le menu Démarrer.</li></ol>`;
}
async function installerConsole(){
  if(consoleInstallee()){ toast('ConsoDevEcoMaZ est déjà installée sur cet appareil'); return; }
  if(deferredInstallPrompt){
    deferredInstallPrompt.prompt();
    const choix = await deferredInstallPrompt.userChoice.catch(() => null);
    deferredInstallPrompt = null;
    if(choix && choix.outcome === 'accepted') toast('Installation en cours…');
    return;
  }
  openModal('📲 Installer ConsoDevEcoMaZ', `<p>Pour avoir la console comme une application :</p>${aideInstallationConsole()}
    <p class="hint-install">L’adresse à ouvrir : <strong>vehizohjunior.github.io/ecomaz-dev-console</strong></p>
    <div style="text-align:right;margin-top:12px;"><button class="btn" type="button" onclick="closeModal()">J’ai compris</button></div>`);
}
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredInstallPrompt = e;
  majBoutonsInstallation();
});
window.addEventListener('appinstalled', () => {
  deferredInstallPrompt = null;
  majBoutonsInstallation();
  toast('ConsoDevEcoMaZ est installée');
});

/* ---------------------------------------------------------------------
   INITIALISATION
   --------------------------------------------------------------------- */
(async function init(){
  majBoutonsInstallation();
  if('serviceWorker' in navigator){
    window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(()=>{}));
  }
  const profil = await chargerProfilCourant();
  if(profil && session.role === 'developpeur'){
    entrerConsole();
    return;
  }
  if(profil && session.role !== 'developpeur'){
    await deconnexion();
    showLoginGate("Ce compte n'a pas accès à la console développeur.");
    return;
  }
  showLoginGate();
})();
