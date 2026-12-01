/* =========================================================================
   ConsoDevEcoMaZ — TOUR DE CONTRÔLE (01/12/2026)
   Demande du fondateur : la console pilote tout EcoMaZ.
   - 🛰️ Tour de contrôle : toutes les écoles en direct (chiffres seulement) et les alertes.
   - 🩺 Veille technique : le robot, les tâches planifiées, les refus de pointage, les erreurs.
   - 💰 Abonnements : installation 200 000 F, maintenance 50 000 F / an, échéances, paiements.
   - 🎛️ Piloter une école : réglages à distance, comptes, message à la direction.
   Serveur : EcoMaZgit/supabase/schema.sql section 140 (tout réservé au rôle développeur,
   aucune donnée personnelle d'élève, chaque réglage inscrit au journal d'audit).
   ========================================================================= */
let ongletConsole = 'tour';
let devTour = [], devVeille = null, devVersionApp = '', devAbos = [], devPaiementsAbo = [];
let minuterieTour = null;
const URL_APP_ECOLES = 'https://vehizohjunior.github.io/ecomaz-app/';
const fcfa = n => (Number(n) || 0).toLocaleString('fr-FR').replace(/ | /g, ' ') + ' F';
const jj = d => d ? new Date(String(d).length === 10 ? d + 'T12:00:00' : d).toLocaleDateString('fr-FR') : '—';
const ilYa = iso => { if(!iso) return 'jamais'; const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000); if(m < 1) return 'à l’instant'; if(m < 60) return `il y a ${m} min`; if(m < 1440) return `il y a ${Math.round(m / 60)} h`; return `il y a ${Math.round(m / 1440)} j`; };
const joursAvant = d => d ? Math.round((new Date(d + 'T12:00:00') - new Date(new Date().toDateString() + ' 12:00')) / 86400000) : null;
const qEsc = s => escapeHtml(String(s || '')).replace(/'/g, "\\'");

function barreOnglets(){
  const o = (k, t) => `<button type="button" class="subtab${ongletConsole === k ? ' active' : ''}" onclick="changerOngletConsole('${k}')">${t}</button>`;
  return `<div class="subtabs onglets-console" role="tablist" aria-label="Console">${o('tour', '🛰️ Tour de contrôle')}${o('ecoles', '🏫 Écoles')}${o('veille', '🩺 Veille technique')}${o('abos', '💰 Abonnements')}</div>`;
}
function changerOngletConsole(k){ ongletConsole = k; renderOngletConsole(); window.scrollTo(0, 0); }
function renderOngletConsole(){
  clearInterval(minuterieTour);
  if(ongletConsole === 'ecoles') return renderVueEcoles();
  $('#viewContainer').innerHTML = `<div class="view active">${barreOnglets()}<div id="zoneOnglet"><div class="hint">Chargement…</div></div></div>`;
  if(ongletConsole === 'tour'){ chargerTour(); minuterieTour = setInterval(() => { if(!document.hidden && ongletConsole === 'tour') chargerTour(true); }, 60000); }
  else if(ongletConsole === 'veille') chargerVeille();
  else if(ongletConsole === 'abos') chargerAbonnements();
}
async function versionAppEnLigne(){
  try{ const t = await (await fetch(URL_APP_ECOLES + 'sw.js?v=' + Date.now(), { cache: 'no-store' })).text(); const m = /ecomaz-shell-v(\d+)/.exec(t); return m ? 'v' + m[1] : '?'; }catch(_e){ return '?'; }
}

/* ------------------------------ 🛰️ Tour de contrôle ------------------------------ */
async function chargerTour(silencieux){
  const z = document.getElementById('zoneOnglet'); if(!z) return;
  try{
    const [t, v, ver] = await Promise.all([sb.rpc('tour_controle'), sb.rpc('veille_technique'), versionAppEnLigne()]);
    if(t.error) throw t.error;
    devTour = t.data || []; devVeille = v.data || null; devVersionApp = ver;
    const zz = document.getElementById('zoneOnglet'); if(zz) zz.innerHTML = renderTour();
  }catch(e){ if(!silencieux) z.innerHTML = `<div class="pin-error" style="display:block;">Impossible de charger : ${escapeHtml(e.message || String(e))}</div>`; }
}
function alertesTour(){
  const a = [], h = new Date().getHours();
  const robot = devVeille && devVeille.robot;
  if(robot && !robot.indisponible){
    const min = robot.derniere ? (Date.now() - new Date(robot.derniere).getTime()) / 60000 : 999;
    if(min > 5) a.push(['red', `Le robot ne tourne plus depuis ${ilYa(robot.derniere)} : rappels, bilans du soir et annonces sont arrêtés.`]);
    if((robot.echecs || []).length) a.push(['amber', `Le robot a signalé ${robot.echecs.length} erreur(s) ces 6 dernières heures (voir Veille technique).`]);
  }
  ((devVeille && devVeille.cron) || []).filter(c => c.echecs_24h > 0).forEach(c => a.push(['red', `Tâche planifiée « ${escapeHtml(c.nom)} » : ${c.echecs_24h} échec(s) en 24 h.`]));
  devTour.filter(e => e.actif && !e.demo).forEach(e => {
    const n = `<strong>${escapeHtml(e.nom)}</strong>`;
    if(e.jour_classe && h >= 9 && e.classes && e.classes_appel < e.classes) a.push([e.classes_appel === 0 ? 'red' : 'amber', `${n} : appel fait dans ${e.classes_appel} classe(s) sur ${e.classes} aujourd’hui.`]);
    if(e.demandes_anciennes) a.push(['amber', `${n} : ${e.demandes_anciennes} demande(s) d’accès en attente depuis plus de 2 jours.`]);
    if(e.erreurs_24h) a.push(['amber', `${n} : ${e.erreurs_24h} erreur(s) rencontrée(s) par les utilisateurs en 24 h.`]);
    if(!e.zone_gps) a.push(['amber', `${n} : zone GPS non réglée, le pointage des enseignants est impossible.`]);
    if(e.refus_pointage >= 3) a.push(['amber', `${n} : ${e.refus_pointage} pointages refusés aujourd’hui.`]);
    const j = joursAvant(e.echeance);
    if(j != null && j < 0) a.push(['red', `${n} : maintenance échue depuis ${-j} jour(s).`]);
    else if(j != null && j <= 30) a.push(['amber', `${n} : maintenance à renouveler dans ${j} jour(s).`]);
    if(!e.installation_payee) a.push(['amber', `${n} : installation pas encore enregistrée comme payée.`]);
    if(!e.derniere_connexion || (Date.now() - new Date(e.derniere_connexion).getTime()) > 3 * 86400000) a.push(['red', `${n} : aucune connexion depuis plus de 3 jours (dernière : ${ilYa(e.derniere_connexion)}).`]);
  });
  return a.sort((x, y) => (x[0] === 'red' ? 0 : 1) - (y[0] === 'red' ? 0 : 1));
}
function renderTour(){
  const reelles = devTour.filter(e => !e.demo), actives = reelles.filter(e => e.actif);
  const s = k => actives.reduce((t, e) => t + (Number(e[k]) || 0), 0);
  const robot = devVeille && devVeille.robot, robotOk = robot && robot.derniere && (Date.now() - new Date(robot.derniere).getTime()) < 5 * 60000;
  const alertes = alertesTour();
  const carte = (num, lib, cl) => `<div class="card tc-kpi ${cl || ''}"><div class="num">${num}</div><div class="label">${lib}</div></div>`;
  return `
  <section class="tc-entete">
    <div><h2>🛰️ Tour de contrôle EcoMaZ</h2><div class="hint">En direct · mis à jour chaque minute · ${new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}</div></div>
    <div class="tc-etats">
      <span class="badge ${robotOk ? 'green' : 'red'}">${robotOk ? '🟢 Robot en marche' : '🔴 Robot arrêté'}</span>
      <span class="badge blue">Application ${escapeHtml(devVersionApp || '?')}</span>
      <button class="btn secondary sm" onclick="chargerTour()">↻ Actualiser</button>
    </div>
  </section>
  <div class="cards">
    ${carte(actives.length, `École(s) active(s)${reelles.length > actives.length ? ` · ${reelles.length - actives.length} suspendue(s)` : ''}`)}
    ${carte(s('eleves'), 'Élèves gérés')}
    ${carte(`${s('eleves_relies')} <small>/ ${s('eleves')}</small>`, 'Élèves reliés à un parent')}
    ${carte(`${s('parents_en_ligne')} <small>· ${s('parents_aujourdhui')} auj.</small>`, 'Parents connectés maintenant', 'vert')}
    ${carte(`${s('personnel_en_ligne')} <small>· ${s('personnel_aujourdhui')} auj.</small>`, 'Personnel connecté maintenant', 'vert')}
    ${carte(`${s('classes_appel')} <small>/ ${s('classes')}</small>`, 'Classes avec l’appel fait aujourd’hui')}
    ${carte(s('pointages'), 'Enseignants pointés aujourd’hui')}
    ${carte(s('paiements'), 'Paiements de scolarité aujourd’hui')}
  </div>
  <div class="panel">
    <div class="panel-head"><div><h2>🚨 Alertes</h2><div class="sub">${alertes.length ? `${alertes.length} point(s) à regarder` : 'Tout va bien'}</div></div></div>
    ${alertes.length ? `<ul class="tc-alertes">${alertes.map(([c, t]) => `<li class="tc-alerte ${c}"><span class="tc-point" aria-hidden="true"></span><span>${t}</span></li>`).join('')}</ul>` : '<div class="hint">✅ Aucune alerte : les écoles et le serveur fonctionnent normalement.</div>'}
  </div>
  <div class="panel">
    <div class="panel-head"><div><h2>🏫 Les écoles en direct</h2><div class="sub">Chiffres seulement, aucune donnée personnelle</div></div>
      <button class="btn" onclick="openCreerEcoleForm()">+ Nouvelle école cliente</button></div>
    <div class="tc-ecoles">${devTour.map(e => {
      const j = joursAvant(e.echeance);
      return `<article class="tc-ecole ${e.actif ? '' : 'suspendue'}">
        <div class="tc-ecole-tete"><strong>${escapeHtml(e.nom)}</strong>
          <span>${e.demo ? '<span class="badge amber">🎭 Démo</span>' : ''}${e.actif ? '' : '<span class="badge red">Suspendue</span>'}
          <span class="badge ${e.parents_en_ligne + e.personnel_en_ligne ? 'green' : 'gray'}">● ${e.parents_en_ligne + e.personnel_en_ligne} en ligne</span></span></div>
        <dl class="tc-chiffres">
          <div><dt>Élèves</dt><dd>${e.eleves}</dd></div>
          <div><dt>Reliés à un parent</dt><dd>${e.eleves_relies}</dd></div>
          <div><dt>Comptes parents</dt><dd>${e.comptes_parents}</dd></div>
          <div><dt>Personnel</dt><dd>${e.comptes_personnel}</dd></div>
          <div><dt>Appel aujourd’hui</dt><dd>${e.classes_appel} / ${e.classes}</dd></div>
          <div><dt>Pointages</dt><dd>${e.pointages}${e.refus_pointage ? ` <small class="tc-rouge">· ${e.refus_pointage} refus</small>` : ''}</dd></div>
          <div><dt>Paiements auj.</dt><dd>${e.paiements}</dd></div>
          <div><dt>Demandes d’accès</dt><dd>${e.demandes_attente}</dd></div>
          <div><dt>Dernière connexion</dt><dd>${ilYa(e.derniere_connexion)}</dd></div>
          <div><dt>Maintenance</dt><dd>${e.echeance ? (j < 0 ? `<span class="tc-rouge">échue</span>` : `jusqu’au ${jj(e.echeance)}`) : '—'}</dd></div>
        </dl>
        <div class="tc-actions">
          <button class="btn sm" onclick="ouvrirPiloterEcole('${e.id}')">🎛️ Piloter</button>
          <button class="btn secondary sm" onclick="ouvrirLiensApplications('${e.id}', '${qEsc(e.nom)}')">📲 Applications</button>
          <button class="btn secondary sm" onclick="ouvrirAbonnement('${e.id}')">💰 Abonnement</button>
        </div>
      </article>`; }).join('') || '<div class="hint">Aucune école pour le moment.</div>'}</div>
  </div>`;
}

/* ------------------------------ 🩺 Veille technique ------------------------------ */
async function chargerVeille(){
  const z = document.getElementById('zoneOnglet'); if(!z) return;
  try{
    const [v, ver, e] = await Promise.all([sb.rpc('veille_technique'), versionAppEnLigne(), sb.rpc('erreurs_recentes', { p_jours: 14 })]);
    if(v.error) throw v.error;
    devVeille = v.data; devVersionApp = ver; devErreurs = rowsToCamel(e.data || []);
    let versionConsole = '?'; try{ const t = await (await fetch('sw.js?v=' + Date.now(), { cache: 'no-store' })).text(); const m = /shell-v(\d+)/.exec(t); versionConsole = m ? 'v' + m[1] : '?'; }catch(_e){}
    const zz = document.getElementById('zoneOnglet'); if(zz) zz.innerHTML = renderVeille(versionConsole);
  }catch(err){ z.innerHTML = `<div class="pin-error" style="display:block;">Impossible de charger : ${escapeHtml(err.message || String(err))}</div>`; }
}
function renderVeille(versionConsole){
  const v = devVeille || {}, r = v.robot || {};
  const robotOk = r.derniere && (Date.now() - new Date(r.derniere).getTime()) < 5 * 60000;
  return `
  <div class="cards">
    <div class="card tc-kpi ${robotOk ? 'vert' : 'rouge'}"><div class="num">${robotOk ? '🟢' : '🔴'}</div><div class="label">Robot (chaque minute) · dernier passage ${ilYa(r.derniere)}</div></div>
    <div class="card tc-kpi"><div class="num">${r.ok_1h ?? '—'} <small>/ ${r.appels_1h ?? '—'}</small></div><div class="label">Passages réussis (1 h)</div></div>
    <div class="card tc-kpi"><div class="num">${r.envois_6h ?? 0}</div><div class="label">Notifications envoyées par le robot (6 h)</div></div>
    <div class="card tc-kpi"><div class="num">${v.telephones_notifies ?? 0}</div><div class="label">Téléphones abonnés aux notifications</div></div>
    <div class="card tc-kpi ${v.erreurs_24h ? 'orange' : ''}"><div class="num">${v.erreurs_24h ?? 0} <small>· ${v.erreurs_7j ?? 0} en 7 j</small></div><div class="label">Erreurs des utilisateurs (24 h)</div></div>
    <div class="card tc-kpi"><div class="num">${v.bilans_taches_hier ?? 0}</div><div class="label">Bilans du soir envoyés hier</div></div>
    <div class="card tc-kpi"><div class="num">${escapeHtml(devVersionApp)} <small>· console ${escapeHtml(versionConsole)}</small></div><div class="label">Versions en ligne</div></div>
    <div class="card tc-kpi"><div class="num">${escapeHtml(v.taille_base || '—')}</div><div class="label">Taille de la base de données</div></div>
  </div>
  <div class="panel">
    <div class="panel-head"><div><h2>🤖 Le robot</h2><div class="sub">Annonces horaires, rappels d’appel, relances de scolarité, bilans du soir… (fonction appelée chaque minute)</div></div></div>
    ${r.indisponible ? `<div class="hint">Informations indisponibles : ${escapeHtml(r.indisponible)}</div>` :
      (r.echecs || []).length ? `<div class="table-wrap"><table><thead><tr><th>Quand</th><th>Statut</th><th>Détail</th></tr></thead><tbody>${r.echecs.map(x => `<tr><td style="white-space:nowrap;">${new Date(x.quand).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</td><td>${x.statut ?? '—'}</td><td><code style="font-size:12px;overflow-wrap:anywhere;">${escapeHtml(x.detail)}</code></td></tr>`).join('')}</tbody></table></div>`
      : '<div class="hint">✅ Aucune erreur du robot ces 6 dernières heures.</div>'}
  </div>
  <div class="panel">
    <div class="panel-head"><div><h2>⏱️ Tâches planifiées</h2></div></div>
    <div class="table-wrap"><table><thead><tr><th>Tâche</th><th>Planning</th><th>Active</th><th>Dernier passage</th><th>Échecs (24 h)</th><th>Dernier échec</th></tr></thead>
    <tbody>${(v.cron || []).map(c => `<tr><td>${escapeHtml(c.nom || '—')}</td><td><code>${escapeHtml(c.planning)}</code></td><td>${c.actif ? '<span class="badge green">Oui</span>' : '<span class="badge red">Non</span>'}</td><td>${ilYa(c.derniere)}</td><td>${c.echecs_24h ? `<span class="badge red">${c.echecs_24h}</span>` : '0'}</td><td><code style="font-size:12px;">${escapeHtml(c.dernier_echec || '—')}</code></td></tr>`).join('') || '<tr><td colspan="6" class="hint">Aucune tâche planifiée.</td></tr>'}</tbody></table></div>
  </div>
  <div class="panel">
    <div class="panel-head"><div><h2>📍 Pointages refusés (7 jours)</h2><div class="sub">« Localisation » = téléphone qui bloque la position ; « Hors zone » = trop loin du point de l’école (point GPS à vérifier si cela se répète)</div></div></div>
    <div class="table-wrap"><table><thead><tr><th>École</th><th>Localisation bloquée</th><th>Hors zone</th><th>Imprécis</th><th>Autres</th><th>Total</th><th></th></tr></thead>
    <tbody>${(v.refus_pointage || []).map(x => `<tr><td>${escapeHtml(x.ecole)}</td><td>${x.localisation}</td><td>${x.hors_zone ? `<span class="badge ${x.hors_zone >= 3 ? 'red' : 'amber'}">${x.hors_zone}</span>` : 0}</td><td>${x.imprecis}</td><td>${x.autres}</td><td><strong>${x.total}</strong></td><td><button class="btn secondary sm" onclick="ouvrirPiloterEcole('${x.ecole_id}')">🎛️ Zone GPS</button></td></tr>`).join('') || '<tr><td colspan="7" class="hint">✅ Aucun refus ces 7 derniers jours.</td></tr>'}</tbody></table></div>
  </div>
  ${renderErreursRecentes()}`;
}

/* ------------------------------ 💰 Abonnements ------------------------------ */
async function chargerAbonnements(){
  const z = document.getElementById('zoneOnglet'); if(!z) return;
  try{
    const [a, p] = await Promise.all([sb.from('abonnements_ecoles').select('*'), sb.from('paiements_abonnement').select('*').order('date_paiement', { ascending: false })]);
    if(a.error) throw a.error; if(p.error) throw p.error;
    devAbos = a.data || []; devPaiementsAbo = p.data || [];
    const zz = document.getElementById('zoneOnglet'); if(zz) zz.innerHTML = renderAbonnements();
  }catch(e){ z.innerHTML = `<div class="pin-error" style="display:block;">Impossible de charger : ${escapeHtml(e.message || String(e))}</div>`; }
}
function etatAbonnement(ecoleId){
  const a = devAbos.find(x => x.ecole_id === ecoleId) || {};
  const pay = devPaiementsAbo.filter(x => x.ecole_id === ecoleId);
  const instPaye = pay.filter(x => x.objet === 'installation').reduce((t, x) => t + x.montant, 0);
  const instDu = Math.max(0, (a.montant_installation ?? 200000) - instPaye);
  const j = joursAvant(a.echeance_maintenance);
  let statut = ['gray', 'Contrat à renseigner'];
  if(a.echeance_maintenance) statut = j < 0 ? ['red', `Échue depuis ${-j} j`] : j <= 30 ? ['amber', `À renouveler dans ${j} j`] : ['green', `À jour (jusqu’au ${jj(a.echeance_maintenance)})`];
  return { a, pay, instPaye, instDu, j, statut };
}
function renderAbonnements(){
  const annee = String(new Date().getFullYear());
  const reelles = devEcoles.filter(e => !e.estDemo);
  const encaisseAnnee = devPaiementsAbo.filter(p => String(p.date_paiement).startsWith(annee)).reduce((t, p) => t + p.montant, 0);
  const aEncaisser = reelles.reduce((t, e) => { const s = etatAbonnement(e.id); return t + s.instDu + (s.j != null && s.j <= 30 ? (s.a.maintenance_annuelle ?? 50000) : 0); }, 0);
  return `
  <div class="cards">
    <div class="card tc-kpi vert"><div class="num">${fcfa(encaisseAnnee)}</div><div class="label">Encaissé en ${annee}</div></div>
    <div class="card tc-kpi orange"><div class="num">${fcfa(aEncaisser)}</div><div class="label">À encaisser (installations dues + maintenances à 30 jours)</div></div>
    <div class="card tc-kpi"><div class="num">${reelles.length}</div><div class="label">École(s) cliente(s)</div></div>
    <div class="card tc-kpi"><div class="num">${fcfa(reelles.reduce((t, e) => t + ((devAbos.find(x => x.ecole_id === e.id) || {}).maintenance_annuelle ?? 50000), 0))}</div><div class="label">Maintenance annuelle totale</div></div>
  </div>
  <div class="panel">
    <div class="panel-head"><div><h2>💰 Abonnements des écoles</h2><div class="sub">Installation 200 000 F · maintenance 50 000 F / an (hébergement, sauvegardes, mises à jour, assistance)</div></div></div>
    <div class="table-wrap"><table><thead><tr><th>École</th><th>Installation</th><th>Maintenance / an</th><th>Échéance</th><th>Statut</th><th>Dernier paiement</th><th>Actions</th></tr></thead>
    <tbody>${reelles.map(e => { const s = etatAbonnement(e.id), der = s.pay[0];
      return `<tr><td><strong>${escapeHtml(e.nomEcole)}</strong></td>
        <td>${s.instDu ? `<span class="badge amber">reste ${fcfa(s.instDu)}</span>` : `<span class="badge green">payée</span>`}</td>
        <td>${fcfa(s.a.maintenance_annuelle ?? 50000)}</td><td>${jj(s.a.echeance_maintenance)}</td>
        <td><span class="badge ${s.statut[0]}">${s.statut[1]}</span></td>
        <td>${der ? `${fcfa(der.montant)} · ${jj(der.date_paiement)}` : '—'}</td>
        <td style="white-space:nowrap;"><button class="btn sm" onclick="ouvrirAbonnement('${e.id}')">Ouvrir</button></td></tr>`; }).join('') || '<tr><td colspan="7" class="hint">Aucune école.</td></tr>'}</tbody></table></div>
  </div>
  <div class="panel">
    <div class="panel-head"><div><h2>🧾 Derniers paiements reçus</h2></div></div>
    <div class="table-wrap"><table><thead><tr><th>Date</th><th>École</th><th>Objet</th><th>Montant</th><th>Mode</th><th>Note</th></tr></thead>
    <tbody>${devPaiementsAbo.slice(0, 30).map(p => `<tr><td>${jj(p.date_paiement)}</td><td>${escapeHtml((devEcoles.find(e => e.id === p.ecole_id) || {}).nomEcole || '—')}</td><td>${p.objet === 'installation' ? 'Installation' : p.objet === 'maintenance' ? 'Maintenance' : 'Autre'}</td><td><strong>${fcfa(p.montant)}</strong></td><td>${escapeHtml(p.mode || '—')}</td><td>${escapeHtml(p.note || '')}</td></tr>`).join('') || '<tr><td colspan="6" class="hint">Aucun paiement enregistré.</td></tr>'}</tbody></table></div>
  </div>`;
}
async function ouvrirAbonnement(ecoleId){
  if(!devAbos.length && !devPaiementsAbo.length){
    const [a, p] = await Promise.all([sb.from('abonnements_ecoles').select('*'), sb.from('paiements_abonnement').select('*').order('date_paiement', { ascending: false })]);
    devAbos = a.data || []; devPaiementsAbo = p.data || [];
  }
  const e = devEcoles.find(x => x.id === ecoleId) || {}, s = etatAbonnement(ecoleId), a = s.a;
  const tel = String(e.telephone || '').replace(/\D/g, ''), telWa = tel ? (tel.length <= 10 ? '225' + tel : tel) : '';
  const rappel = `Bonjour, ici l’équipe EcoMaZ. La maintenance annuelle d’EcoMaZ pour ${e.nomEcole || 'votre école'} (hébergement, sauvegardes, mises à jour et assistance) ${s.j != null && s.j < 0 ? 'est arrivée à échéance le ' + jj(a.echeance_maintenance) : 'arrive à échéance le ' + jj(a.echeance_maintenance)} : ${fcfa(a.maintenance_annuelle ?? 50000)}. Merci de votre confiance !`;
  openModal(`💰 Abonnement — ${escapeHtml(e.nomEcole || '')}`, `
    <div class="section-note"><strong>${s.statut[1]}</strong> · installation ${s.instDu ? `: reste ${fcfa(s.instDu)}` : 'payée'}</div>
    <h3 class="tc-h3">Contrat</h3>
    <form onsubmit="return enregistrerContrat(event, '${ecoleId}')" class="form-grid">
      <div class="field"><label>Date d’installation</label><input type="date" name="date_installation" value="${a.date_installation || ''}"></div>
      <div class="field"><label>Montant de l’installation (F)</label><input type="number" min="0" step="1000" name="montant_installation" value="${a.montant_installation ?? 200000}"></div>
      <div class="field"><label>Maintenance annuelle (F)</label><input type="number" min="0" step="1000" name="maintenance_annuelle" value="${a.maintenance_annuelle ?? 50000}"></div>
      <div class="field"><label>Échéance de la maintenance</label><input type="date" name="echeance_maintenance" value="${a.echeance_maintenance || ''}"></div>
      <div class="field" style="grid-column:1/-1;"><label>Note</label><input type="text" maxlength="500" name="note" value="${escapeHtml(a.note || '')}"></div>
      <div class="form-actions" style="grid-column:1/-1;"><button class="btn" type="submit">Enregistrer le contrat</button></div>
    </form>
    <h3 class="tc-h3">Enregistrer un paiement reçu</h3>
    <form onsubmit="return enregistrerPaiementAbo(event, '${ecoleId}')" class="form-grid">
      <div class="field"><label>Objet</label><select name="objet" onchange="this.form.montant.value = this.value === 'installation' ? ${s.instDu || (a.montant_installation ?? 200000)} : this.value === 'maintenance' ? ${a.maintenance_annuelle ?? 50000} : ''">
        <option value="maintenance">Maintenance annuelle</option><option value="installation"${s.instDu ? ' selected' : ''}>Installation</option><option value="autre">Autre</option></select></div>
      <div class="field"><label>Montant (F)</label><input type="number" min="1" step="1" name="montant" required value="${s.instDu || (a.maintenance_annuelle ?? 50000)}"></div>
      <div class="field"><label>Date</label><input type="date" name="date_paiement" required value="${new Date().toISOString().slice(0, 10)}"></div>
      <div class="field"><label>Mode</label><select name="mode"><option>Mobile Money</option><option>Espèces</option><option>Virement</option><option>Chèque</option></select></div>
      <div class="field" style="grid-column:1/-1;"><label>Note</label><input type="text" maxlength="300" name="note" placeholder="Ex. : reçu n°…"></div>
      <div class="hint" style="grid-column:1/-1;">Maintenance : l’échéance avance automatiquement d’un an.</div>
      <div class="form-actions" style="grid-column:1/-1;"><button class="btn" type="submit">Enregistrer le paiement</button></div>
    </form>
    ${a.echeance_maintenance ? `<h3 class="tc-h3">Rappel à l’école</h3><p class="hint">${escapeHtml(rappel)}</p>
      <a class="btn secondary sm" href="https://wa.me/${telWa}?text=${encodeURIComponent(rappel)}" target="_blank" rel="noopener">📲 Envoyer le rappel par WhatsApp${tel ? '' : ' (choisir le contact)'}</a>` : ''}
    ${s.pay.length ? `<h3 class="tc-h3">Historique</h3><div class="table-wrap"><table><thead><tr><th>Date</th><th>Objet</th><th>Montant</th><th>Mode</th></tr></thead><tbody>${s.pay.map(p => `<tr><td>${jj(p.date_paiement)}</td><td>${escapeHtml(p.objet)}</td><td>${fcfa(p.montant)}</td><td>${escapeHtml(p.mode || '—')}</td></tr>`).join('')}</tbody></table></div>` : ''}
    <div class="form-actions"><button type="button" class="btn secondary" onclick="closeModal()">Fermer</button></div>`);
}
async function journalConsole(action, ecoleId, details){
  try{ await sb.from('journal_console_dev').insert({ action, ecole_id: ecoleId, ecole_nom: (devEcoles.find(e => e.id === ecoleId) || {}).nomEcole || '', details, auteur_nom: session.nomComplet || '' }); }catch(_e){}
}
async function enregistrerContrat(ev, ecoleId){
  ev.preventDefault(); const f = new FormData(ev.target);
  const ligne = { ecole_id: ecoleId, date_installation: f.get('date_installation') || null, montant_installation: Number(f.get('montant_installation')) || 0,
    maintenance_annuelle: Number(f.get('maintenance_annuelle')) || 0, echeance_maintenance: f.get('echeance_maintenance') || null, note: String(f.get('note') || '').trim(), updated_at: new Date().toISOString() };
  const { error } = await sb.from('abonnements_ecoles').upsert(ligne, { onConflict: 'ecole_id' });
  if(error){ toast('Erreur : ' + error.message); return false; }
  await journalConsole('contrat_abonnement', ecoleId, ligne);
  devAbos = devAbos.filter(x => x.ecole_id !== ecoleId).concat(ligne);
  toast('Contrat enregistré ✅'); closeModal(); if(ongletConsole === 'abos') chargerAbonnements(); else if(ongletConsole === 'tour') chargerTour(true);
  return false;
}
async function enregistrerPaiementAbo(ev, ecoleId){
  ev.preventDefault(); const f = new FormData(ev.target);
  const objet = f.get('objet'), montant = Math.round(Number(f.get('montant')) || 0), date = f.get('date_paiement');
  if(montant <= 0){ toast('Montant invalide'); return false; }
  const a = devAbos.find(x => x.ecole_id === ecoleId) || {};
  let nouvelle = null;
  if(objet === 'maintenance'){
    const base = a.echeance_maintenance && a.echeance_maintenance > date ? a.echeance_maintenance : date;
    const d = new Date(base + 'T12:00:00'); d.setFullYear(d.getFullYear() + 1); nouvelle = d.toISOString().slice(0, 10);
  }
  const { error } = await sb.from('paiements_abonnement').insert({ ecole_id: ecoleId, objet, montant, date_paiement: date, mode: f.get('mode') || '', note: String(f.get('note') || '').trim(), nouvelle_echeance: nouvelle });
  if(error){ toast('Erreur : ' + error.message); return false; }
  if(nouvelle || (objet === 'installation' && !a.date_installation)){
    const maj = { ecole_id: ecoleId, updated_at: new Date().toISOString() };
    if(nouvelle) maj.echeance_maintenance = nouvelle;
    if(objet === 'installation' && !a.date_installation) maj.date_installation = date;
    await sb.from('abonnements_ecoles').upsert(Object.assign({ montant_installation: a.montant_installation ?? 200000, maintenance_annuelle: a.maintenance_annuelle ?? 50000 }, a, maj), { onConflict: 'ecole_id' });
  }
  await journalConsole('paiement_abonnement', ecoleId, { objet, montant, date, nouvelle_echeance: nouvelle });
  devAbos = []; devPaiementsAbo = [];
  toast(`Paiement de ${fcfa(montant)} enregistré ✅${nouvelle ? ' · échéance au ' + jj(nouvelle) : ''}`); closeModal();
  if(ongletConsole === 'abos') chargerAbonnements(); else if(ongletConsole === 'tour') chargerTour(true);
  return false;
}

/* ------------------------------ 🎛️ Piloter une école ------------------------------ */
let pilote = { id: null, data: null, onglet: 'reglages' };
async function ouvrirPiloterEcole(ecoleId, onglet){
  pilote = { id: ecoleId, data: null, onglet: onglet || 'reglages' };
  openModal('🎛️ Piloter l’école', '<div class="hint">Chargement…</div>');
  const { data, error } = await sb.rpc('console_reglages_ecole', { p_ecole: ecoleId });
  if(error){ openModal('Erreur', `<div class="pin-error" style="display:block;">${escapeHtml(error.message)}</div>`); return; }
  pilote.data = data; renderPilote();
}
function renderPilote(){
  const d = pilote.data, o = (k, t) => `<button type="button" class="subtab${pilote.onglet === k ? ' active' : ''}" onclick="pilote.onglet='${k}'; renderPilote()">${t}</button>`;
  let corps = '';
  if(pilote.onglet === 'reglages') corps = `
    <form onsubmit="return enregistrerReglagesPilote(event)">
      <h3 class="tc-h3">📍 Zone GPS du pointage</h3>
      <div class="form-grid">
        <div class="field"><label>Latitude</label><input type="number" step="any" name="geofence_latitude" value="${d.geofence_latitude ?? ''}"></div>
        <div class="field"><label>Longitude</label><input type="number" step="any" name="geofence_longitude" value="${d.geofence_longitude ?? ''}"></div>
        <div class="field"><label>Rayon (mètres)</label><input type="number" min="10" max="2000" step="10" name="geofence_rayon_metres" value="${d.geofence_rayon_metres ?? 100}"></div>
      </div>
      ${d.geofence_latitude != null ? `<a class="hint" href="https://www.google.com/maps?q=${d.geofence_latitude},${d.geofence_longitude}" target="_blank" rel="noopener">🗺️ Voir le point sur la carte</a>` : '<div class="hint">Zone non réglée : le pointage des enseignants est impossible.</div>'}
      <p class="hint">Le plus fiable reste que la direction relève la position au milieu de la cour (Paramètres → Zone de l’établissement). Ici, vous corrigez à distance.</p>
      <h3 class="tc-h3">👪 Ce que voient les parents</h3>
      <label class="tc-case"><input type="checkbox" name="scolarite_visible_parents" ${d.scolarite_visible_parents ? 'checked' : ''}> Scolarité visible par les parents (reste à payer, reçus, paiement Mobile Money)</label>
      <label class="tc-case"><input type="checkbox" name="notes_continues_parents" ${d.notes_continues_parents ? 'checked' : ''}> Notes visibles au fil de l’eau (sans attendre les bulletins)</label>
      <h3 class="tc-h3">📋 Tâches obligatoires du personnel</h3>
      <label class="tc-case"><input type="checkbox" name="taches_actif" ${d.taches_actif ? 'checked' : ''}> Suivi des tâches et bilan du soir activés</label>
      <div class="field" style="max-width:200px;"><label>Heure du bilan du soir</label><input type="time" name="taches_heure" value="${escapeHtml(d.taches_heure || '18:30')}"></div>
      <div class="form-actions"><button class="btn" type="submit">Enregistrer les réglages</button></div>
    </form>`;
  else if(pilote.onglet === 'comptes') corps = `
    <p class="hint">${d.comptes.length} compte(s) du personnel · ${d.nb_parents} compte(s) parent (non listés : vie privée des familles).</p>
    <div class="table-wrap"><table><thead><tr><th>Nom</th><th>Fonction</th><th>Email</th><th>Dernière connexion</th><th></th></tr></thead>
    <tbody>${d.comptes.map(c => `<tr><td>${escapeHtml(c.nom)}</td><td>${escapeHtml({ direction: 'Direction', fondation: 'Fondation', secretariat: 'Secrétariat', enseignant: 'Enseignant(e)', portier: 'Portier' }[c.role] || c.role)}</td>
      <td style="overflow-wrap:anywhere;">${escapeHtml(c.email || '—')}</td><td>${ilYa(c.derniere_connexion)}</td>
      <td>${c.email && ['direction', 'fondation', 'secretariat'].includes(c.role) ? `<button class="btn secondary sm" onclick="envoyerLienMotDePasse('${qEsc(c.email)}', '${qEsc(c.nom)}')">✉️ Nouveau mot de passe</button>` : '<span class="hint">Google</span>'}</td></tr>`).join('') || '<tr><td colspan="5" class="hint">Aucun compte.</td></tr>'}</tbody></table></div>
    <h3 class="tc-h3">➕ Ajouter un compte (direction, fondation, secrétariat)</h3>
    <form onsubmit="return ajouterComptePilote(event)" class="form-grid">
      <div class="field"><label>Nom complet</label><input name="nom" required maxlength="80"></div>
      <div class="field"><label>Email</label><input type="email" name="email" required autocomplete="off"></div>
      <div class="field"><label>Fonction</label><select name="role"><option value="direction">Direction</option><option value="fondation">Fondation</option><option value="secretariat">Secrétariat</option></select></div>
      <div class="field"><label>Mot de passe provisoire</label><input name="motDePasse" required minlength="8" value="${genererMotDePasseRobuste()}"></div>
      <div class="hint" style="grid-column:1/-1;">Notez le mot de passe avant d’enregistrer et remettez-le à la personne : elle devra le changer à la première connexion. Les enseignants, parents et portier s’inscrivent eux-mêmes avec Google.</div>
      <div class="form-actions" style="grid-column:1/-1;"><button class="btn" type="submit">Créer le compte</button></div>
    </form>`;
  else corps = `
    <form onsubmit="return envoyerMessagePilote(event)">
      <div class="field"><label>Titre</label><input name="titre" required minlength="3" maxlength="120" placeholder="Ex. : Mise à jour importante"></div>
      <div class="field"><label>Message à la direction</label><textarea name="texte" required minlength="3" maxlength="1500" rows="5" placeholder="Il s’affichera à la direction et à la fondation dès leur prochaine ouverture d’EcoMaZ."></textarea></div>
      <label class="tc-case"><input type="checkbox" name="whatsapp" checked> Ouvrir aussi WhatsApp pour l’envoyer au numéro de l’école${d.telephone ? ` (${escapeHtml(d.telephone)})` : ''}</label>
      <div class="form-actions"><button class="btn" type="submit">Envoyer le message</button></div>
    </form>
    <h3 class="tc-h3">Messages envoyés</h3>
    ${d.messages.length ? `<ul class="tc-messages">${d.messages.map(m => `<li><strong>${escapeHtml(m.titre)}</strong> <span class="badge ${m.lu ? 'green' : 'amber'}">${m.lu ? 'Lu ' + ilYa(m.lu) : 'Pas encore lu'}</span><div class="hint">${escapeHtml(m.texte)}</div><small class="hint">Envoyé ${ilYa(m.envoye)}</small></li>`).join('')}</ul>` : '<p class="hint">Aucun message envoyé.</p>'}`;
  openModal(`🎛️ Piloter — ${escapeHtml(d.nom)}`, `<div class="subtabs">${o('reglages', '⚙️ Réglages')}${o('comptes', '👥 Comptes')}${o('message', '📣 Message à la direction')}</div>${corps}
    <div class="form-actions"><button type="button" class="btn secondary" onclick="closeModal()">Fermer</button></div>`);
}
async function enregistrerReglagesPilote(ev){
  ev.preventDefault(); const f = ev.target, d = pilote.data, p = {};
  const num = n => f[n].value === '' ? null : Number(f[n].value);
  [['geofence_latitude', num('geofence_latitude')], ['geofence_longitude', num('geofence_longitude')], ['geofence_rayon_metres', num('geofence_rayon_metres')]]
    .forEach(([k, v]) => { if(v != null && v !== d[k]) p[k] = v; });
  ['scolarite_visible_parents', 'notes_continues_parents', 'taches_actif'].forEach(k => { if(f[k].checked !== !!d[k]) p[k] = f[k].checked; });
  if(f.taches_heure.value && f.taches_heure.value !== d.taches_heure) p.taches_heure = f.taches_heure.value;
  if(!Object.keys(p).length){ toast('Aucun changement'); return false; }
  const { error } = await sb.rpc('console_regler_ecole', { p_ecole: pilote.id, p });
  if(error){ toast('Erreur : ' + error.message); return false; }
  toast('Réglages enregistrés ✅ (inscrits au journal d’audit)');
  ouvrirPiloterEcole(pilote.id, 'reglages');
  return false;
}
async function envoyerLienMotDePasse(email, nom){
  if(!confirm(`Envoyer à ${nom} (${email}) un email pour choisir un nouveau mot de passe ?`)) return;
  const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: URL_APP_ECOLES });
  if(error){ toast('Erreur : ' + error.message); return; }
  await journalConsole('lien_mot_de_passe', pilote.id, { email });
  toast('Email envoyé ✅ : la personne clique le lien reçu pour choisir son mot de passe.');
}
async function ajouterComptePilote(ev){
  ev.preventDefault(); const f = new FormData(ev.target);
  const corps = { mode: 'ajouter_compte', ecoleId: pilote.id, nom: String(f.get('nom')).trim(), email: String(f.get('email')).trim().toLowerCase(), role: f.get('role'), motDePasse: String(f.get('motDePasse')) };
  const { data, error } = await sb.functions.invoke('creer-ecole-cliente', { body: corps });
  if(error || (data && data.ok === false)){ toast('Erreur : ' + (error ? await messageErreurFonction(error) : data.error)); return false; }
  openModal('✅ Compte créé', `<p><strong>${escapeHtml(corps.nom)}</strong> peut se connecter à l’application principale de l’école :</p>
    <p>Email : <strong>${escapeHtml(corps.email)}</strong><br>Mot de passe provisoire : <strong>${escapeHtml(corps.motDePasse)}</strong></p>
    <p class="hint">Copiez ces informations maintenant et remettez-les à la personne (de vive voix ou par WhatsApp). Ce mot de passe ne sera plus affiché.</p>
    <div class="form-actions"><button class="btn secondary" type="button" onclick="copierLien('Email : ${qEsc(corps.email)} — Mot de passe provisoire : ${qEsc(corps.motDePasse)} — Application : ${URL_APP_ECOLES}')">📋 Copier</button>
    <button class="btn" type="button" onclick="ouvrirPiloterEcole('${pilote.id}', 'comptes')">Revenir aux comptes</button></div>`);
  return false;
}
async function envoyerMessagePilote(ev){
  ev.preventDefault(); const f = new FormData(ev.target), d = pilote.data;
  const titre = String(f.get('titre')).trim(), texte = String(f.get('texte')).trim();
  const { error } = await sb.from('messages_console').insert({ ecole_id: pilote.id, titre, texte });
  if(error){ toast('Erreur : ' + error.message); return false; }
  await journalConsole('message_direction', pilote.id, { titre });
  if(f.get('whatsapp')){
    const tel = String(d.telephone || '').replace(/\D/g, ''), telWa = tel ? (tel.length <= 10 ? '225' + tel : tel) : '';
    window.open(`https://wa.me/${telWa}?text=${encodeURIComponent(`📣 ${titre}\n\n${texte}\n\n— L’équipe EcoMaZ`)}`, '_blank', 'noopener');
  }
  toast('Message envoyé ✅ : la direction le verra à sa prochaine ouverture d’EcoMaZ.');
  ouvrirPiloterEcole(pilote.id, 'message');
  return false;
}
