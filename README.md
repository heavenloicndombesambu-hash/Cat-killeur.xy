# CAT KILLEUR

Jeu multijoueur original de déduction sociale développé par le studio CAT AND COW.

## État actuel
La première tranche de développement comprend :
- un menu web responsive aux couleurs CAT KILLEUR ;
- des écrans de choix de mode, création de salon, recherche de salons et entrée par code ;
- un serveur Node.js avec API de création, liste, consultation et entrée dans un salon ;
- validation côté serveur des pseudos, cartes et capacités de 4 à 20 joueurs ;
- une salle d'attente qui affiche l'hôte et les joueurs présents ;
- des tests automatisés du serveur et du parcours de création/entrée.

**Le moteur de première partie est intégré, mais CAT KILLEUR reste en développement et n'est pas prêt pour une ouverture publique.** Le serveur attribue les rôles, expose les tâches et valide les déplacements, sabotages, réparations, signalements et votes. Les mises à jour de salon et de partie passent par Server-Sent Events. L'écran de partie possède maintenant une scène Canvas dessinée en code, des personnages-chats originaux animés, des noms au-dessus des joueurs, une caméra qui suit le joueur et des contrôles tactiles. Cette scène est un premier rendu technique : les illustrations finales/sprites et les effets propres aux rôles restent à produire (collisions avec les décors et animation de marche sont en place). Neuf cartes jouables (école, hôtel, monde sous-marin, station spatiale chat, château hanté, plage et port, forêt enchantée, centre commercial, laboratoire secret), chacune avec sa disposition de salles, ses obstacles, ses tâches thématiques et sa palette, choisissables par le créateur du salon. Le code de persistance PostgreSQL est intégré, mais aucune base n'est actuellement provisionnée ou reliée à `DATABASE_URL` sur Render. Les comptes, la boutique, l'inventaire, les amis et la progression ne pourront être testés en production qu'après cette configuration.

## Comptes et base de données

Le schéma PostgreSQL est dans `database/schema.sql`. Le serveur utilise `DATABASE_URL` et le pilote `pg`, puis applique le schéma automatiquement au démarrage si la base est accessible. Tant que `DATABASE_URL` n'est pas reliée au service, les routes de compte répondent volontairement `503` ; aucun compte persistant ne peut être créé. Les mots de passe sont hachés avec scrypt côté serveur et les sessions utilisent un jeton aléatoire HttpOnly dont seul le hash est stocké. Voir `docs/DATABASE_SETUP.md`.\n\n## Architecture
Voir docs/ARCHITECTURE.md et docs/UI_DIRECTION.md.

## Prérequis
- Node.js 20 ou supérieur
- npm

## Démarrage local
Depuis la racine du dépôt :

    npm start

Ouvrir ensuite http://localhost:3000.
Contrôle de santé : http://localhost:3000/health.

## Vérifications
    npm run check
    npm test

GitHub Actions exécute ces deux commandes lors des push sur main et des pull requests vers main.

## Principes
- Le serveur valide les actions, résultats, monnaies et achats.
- Aucun secret, mot de passe ou clé privée dans Git.
- Une fonctionnalité n'est terminée qu'après vérification et tests.
- Les limites et étapes restantes sont documentées.


## Bots configurables

L’hôte peut choisir entre 0 et le nombre de places disponibles moins une place pour lui-même. Les bots sont ajoutés au salon dès sa création. Difficultés proposées : facile, normal, difficile, impossible et démon. Une première boucle automatique de bots existe dans le moteur (déplacements, tâches et actions basiques selon leur équipe). Leur IA va aux objectifs, utilise les pouvoirs, signale les corps et vote selon des indices publics. Le salon possède un chat visible sous le code du salon (joueurs et bots « Prêt ! », spectateurs en lecture seule). Pendant les réunions, un panneau plein écran avec onglets Discussion/Vote affiche le chat immédiatement, et les bots y parlent : alibis, accusations, défenses, mensonges des méchants et messages de fantômes, marqués « BOT » dans la discussion. Ils comprennent les questions en français libre (fautes et SMS tolérés) et répondent selon l'état réel de la partie, dans le salon comme en réunion : alibi, suspect, explication des rôles et des cartes, aide, blagues, heure, calculs… avec mémoire des accusations et personnalités différentes.


## Parties en ligne (première version serveur)

- Le lancement est réservé à l'hôte et exige au moins 4 joueurs ainsi que tous les humains prêts.
- Les rôles sont attribués côté serveur et le joueur ne reçoit que son propre rôle.
- Les tâches, sabotages, réparations, signalements et votes sont validés par le serveur.
- Les bots jouent une première boucle automatique (déplacements, tâches et actions selon leur équipe).
- Les salons et états de partie sont enregistrés dans game_rooms et game_sessions ; les événements sont conservés dans game_events.
- Les mises à jour sont diffusées par Server-Sent Events. Le client conserve la session de salon dans la session du navigateur pour pouvoir la restaurer après rechargement.

Les vraies parties multijoueur se lancent même sans base grâce au mode invité (pseudo temporaire). Pour activer comptes, boutique, passe, amis, progression et persistance des salons, configurer `DATABASE_URL` sur Render (procédure pas à pas dans docs/DATABASE_SETUP.md). Le serveur applique automatiquement `database/schema.sql` au démarrage. Sans PostgreSQL, les routes de compte répondent 503 proprement.

## Réglages du créateur

Dans le lobby, le créateur du salon choisit la durée de discussion (chat bloqué dès qu'un corps est signalé : 0, 12, 15, 30, 45 ou 60 s), la durée du vote (30, 48, 60 ou 90 s) et les rôles activés parmi les 22 (presets « Tout activer » et « Classique » 16 rôles). L'Équipier reste toujours disponible et au moins un rôle Méchant doit rester activé. Les réglages sont visibles par tous, modifiables seulement par le créateur avant le lancement, et appliqués côté serveur.

## Gameplay de déduction (27/12/2026)

Mécaniques inspirées des jeux de déduction, identité CAT KILLEUR originale : tâches en **6 mini-jeux tactiles** (fils colorés, jauge à maintenir, code à taper, tri d'objets, nettoyage de traces, interrupteurs) validés par le serveur — un humain ne peut pas valider une tâche sans réussir le mini-jeu, les bots prennent le temps de la tâche, les fantômes aussi. **Passages secrets** reliés en réseau sur chaque carte, réservés aux méchants et à l'Ingénieur, avec témoins possibles. **5 sabotages** : panne électrique (vision des gentils réduite), réacteur critique à réparer à deux consoles, portes verrouillées temporairement, communications brouillées (tâches cachées) et cantine sabotée, avec recharge. **Vision limitée** côté serveur (rayon + ligne de vue derrière les meubles), halo lumineux autour du chat, mini-carte sans les autres joueurs. Le créateur règle aussi vitesse, vision, recharge d'élimination, nombre de tâches et réunions d'urgence dans le lobby. Qualité : carte pré-dessinée en cache, salles détaillées, interpolation fluide, sons synthétisés et ambiance selon les réglages.
