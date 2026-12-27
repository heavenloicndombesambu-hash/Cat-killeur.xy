# Architecture technique de CAT KILLEUR

## Objectif
Jeu de déduction sociale multijoueur original du studio CAT AND COW : client web/mobile (paysage, tactile), serveur Node.js autoritaire pour les parties, les rôles, les récompenses et les sauvegardes.

## État actuel (26 décembre 2026)
- **Client** (`client/`) : menu responsive bleu/violet/cyan, Canvas 2D vue du dessus, caméra suiveuse, personnages chat/vache animés (marche, hologramme, corps, marqueurs de tâches, obstacles dessinés), contrôles tactiles et clavier, entraînement local, réglages (sons, musique, vibrations, vitesse) sauvegardés sur l'appareil et sur le compte.
- **Serveur** (`server/index.js`) : HTTP natif Node ≥ 20, API JSON, Server-Sent Events pour la synchronisation salon/partie, limitation de débit par IP, protection CSRF par en-tête `X-CK-Client`, en-têtes de sécurité.
- **Cartes** (`server/maps.js`) : 9 cartes 1000x700 (école, hôtel, monde sous-marin + station spatiale chat, château hanté, plage et port, forêt enchantée, centre commercial, laboratoire secret), salles étiquetées, obstacles/collisions, tâches thématiques, spawns, passages de l'Ingénieur et points de sabotage par carte ; le client dessine depuis les données envoyées par le serveur.
- **Moteur** (`server/game-engine.js`) : 22 rôles (16 validés du document officiel + Juge, Médecin, Ingénieur, Scientifique, Sniper, Dodo gardés sur décision du créateur), tâches localisées sur la carte, sabotages/réparations, éliminations avec délais et portées, pouvoirs validés côté serveur, réunions et votes, victoires gentils/méchants/neutres (Dodo, Pélican), collisions avec les décors, bots facile → démon qui vont à leurs objectifs, utilisent leurs pouvoirs, signalent les corps et votent selon des indices publics.
- **Salons** : 4 à 20 joueurs, publics/privés, code à 6 caractères, bots configurables, prêt, retrait par l'hôte, invitations entre comptes, spectateurs en lecture seule, reconnexion par session restaurée après rechargement.
- **Mode invité** : créer/rejoindre un salon et lancer une vraie partie multijoueur sans compte et sans base, pseudo temporaire. Comptes, boutique, passe, amis et progression exigent PostgreSQL.
- **Comptes et progression** (PostgreSQL) : inscription/connexion (scrypt, cookie HttpOnly SameSite=Lax, Secure en production), profil, historique, boutique (skins, animaux, accessoires, décorations de lobby ; vitrine « Boutique du jour » automatique : 6 articles en promo -20 %/-30 %/-50 % calculés côté serveur depuis la date Europe/Paris dans `server/daily-shop.js`, changement à minuit sans cron ni redéploiement, prix promo appliqué à l'achat par le serveur, récompenses du passe exclues), inventaire/équipement par catégorie, amis et invitations, passe 27 niveaux avec récompenses réclamables, classement public, XP et Cataris après match.
- **Persistance** : schéma idempotent `database/schema.sql` appliqué au démarrage si `DATABASE_URL` est définie ; salons/parties/événements sauvegardés, parties en cours restaurées au redémarrage. Sans base, routes de compte en 503 propre et mode invité jouable (salons en mémoire).
- **Tests** : `npm run check` + `npm test` (moteur et serveur, dont parcours multijoueur invité à deux clients sans base).

## Limites honnêtes
- `DATABASE_URL` pas encore raccordée sur Render : comptes/progression indisponibles en production tant que ce n'est pas fait (procédure : `docs/DATABASE_SETUP.md`). Base gratuite de test : expiration le 22 janvier 2027.
- Illustrations finales/sprites et effets par rôle : rendu Canvas dessiné en code, pas d'assets finaux.
- Bots : déduction simple sur indices publics. Pendant les réunions, ils parlent dans le chat (alibis, accusations fondées sur les indices, défenses, mensonges des méchants, chat des fantômes) avec des phrases variées composées depuis l'état réel de la partie ; ils comprennent le français libre des joueurs (fautes et langage SMS tolérés) via un moteur de conversation 100 % local (`server/bot-brain.js`, aucun service externe) : intentions (alibi, suspect, rôle, aide, blagues, boutique, cartes…), mémoire de la réunion (accusations, relances), personnalités par pseudo, réponses dans le salon comme en réunion, méchants qui mentent sans jamais révéler leur rôle.
- Interface d'administration réservée aux comptes admin (maximum 2 admins avec le code 7A3 dans le pseudo, une 3e personne part en cellule 2 heures ; nomination depuis le panneau ou liste exacte ADMIN_USERNAMES ; voir docs/ADMIN.md) : comptes, Cataris, ban/déban, salons. Cataris infini pour les admins. Pas de paiement réel ; premium du passe débloqué par le champ en base pour l'instant.
- Vraie partie à plusieurs humains sur iPhone/Android encore à tester avec le créateur.

## Responsabilités
- **Client** : affiche l'état du serveur, n'en décide jamais seul.
- **Serveur** : valide salons, déplacements (vitesse + collisions), actions, rôles, votes, victoires, monnaies, achats ; limite le débit ; jamais de confiance au client pour soldes/propriété.
- **Données** : PostgreSQL pour le persistant ; secrets uniquement en variables d'environnement, jamais dans Git ni dans un message.

## Phases du document officiel
1. Architecture et fondations — fait.
2. Personnage, déplacements, caméra — fait.
3. Carte et environnement — fait (9 cartes dans `server/maps.js`, géométries/tâches/obstacles propres à chacune, collisions, sélection par le créateur).
4. Tâches et gameplay — fait.
5. Rôles — fait (22 rôles testés).
6. Multijoueur et serveur — fait (salons, codes, invitations, spectateurs, reconnexion, invité).
7. Comptes et sauvegardes — code fait, raccordement Render à faire avec le créateur.
8. Boutique et progression — fait.
9. Interfaces et animations — fait (sprites finaux restants).
10. Tests/corrections/déploiement — tests verts ; déploiement après accord pour pousser sur GitHub.

## Critères de qualité
- Pas de bouton décoratif présenté comme une fonctionnalité.
- Pas de fausse sauvegarde ni de données de démonstration présentées comme réelles.
- Aucun secret dans le dépôt.
- Tests automatisés pour les routes et règles importantes.
- Test multiclient avant de déclarer le multijoueur opérationnel.

## Mécaniques de déduction et qualité (27/12/2026)

- **Tâches mini-jeux** : `startTask` émet un défi (fils, jauge, code, tri, nettoyage, interrupteurs), `completeTask` vérifie la preuve côté serveur pour les humains ; les bots occupent un tour sur place avant de valider, fantômes compris.
- **Passages secrets** : `useVent` (entrer/voyager/sortir), réseau relié par carte, réservé aux méchants et à l'Ingénieur, invisible pour les vivants, témoins enregistrés (`ventSightings`) et suspicion des bots.
- **Sabotages** : `SABOTAGE_DEFS` (électrique, réacteur à deux consoles, portes bloquantes, communications, cantine), points de réparation par carte, recharge après fin, expiration critique = victoire méchante sinon simple fin.
- **Vision** : `effectiveVisionRadius` + ligne de vue ; `publicGame` ne transmet que les joueurs/corps visibles (réunion, fantômes et spectateurs voient tout), mini-carte limitée à soi-même, tâches et points de sabotage.
- **Réglages créateur** : vitesse, vision, recharge d'élimination, nombre de tâches, urgences — normalisés serveur, affichés dans le lobby, appliqués au moteur et aux bots.
- **Qualité client** : fond de carte statique pré-dessiné en cache (`buildMapLayer`), détails de salles déterministes, culling des obstacles hors caméra, interpolation selon le temps réel, particules plafonnées, sons synthétisés et ambiance selon réglages, aucune reconstruction d'écran sur les seules positions.
