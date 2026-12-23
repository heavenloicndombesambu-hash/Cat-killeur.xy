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

**Le moteur de première partie est intégré, mais CAT KILLEUR reste en développement et n'est pas prêt pour une ouverture publique.** Le serveur attribue les rôles, expose les tâches et valide les déplacements, sabotages, réparations, signalements et votes. Les mises à jour de salon et de partie passent par Server-Sent Events. L'écran de partie possède maintenant une scène Canvas dessinée en code, des personnages-chats originaux animés, des noms au-dessus des joueurs, une caméra qui suit le joueur et des contrôles tactiles. Cette scène est un premier rendu technique : les illustrations finales, les animations de marche avancées, les cartes complètes et les effets propres aux rôles restent à produire. PostgreSQL est provisionné sur Render en formule gratuite temporaire ; il faut encore relier sa chaîne interne à `DATABASE_URL` du service. Le serveur applique ensuite `database/schema.sql` automatiquement au démarrage. Les comptes, boutique, inventaire et demandes d'amis ont des routes côté serveur, mais leur fonctionnement en production doit être vérifié après connexion de la base.

## Comptes et base de données\n\nLe schéma PostgreSQL est dans `database/schema.sql`. Le serveur utilise `DATABASE_URL` et le pilote `pg`. Tant que la base n’est pas provisionnée et le schéma appliqué, les routes de compte répondent volontairement `503` ; aucun compte persistant ne peut être créé. Les mots de passe sont hachés avec scrypt côté serveur et les sessions utilisent un jeton aléatoire HttpOnly dont seul le hash est stocké. Voir `docs/DATABASE_SETUP.md`.\n\n## Architecture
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

L’hôte peut choisir entre 0 et le nombre de places disponibles moins une place pour lui-même. Les bots sont ajoutés au salon dès sa création. Difficultés proposées : facile, normal, difficile, impossible et démon. À ce stade, les bots sont des occupants de salon : leur IA de déplacement, de tâches et de déduction n’est pas encore implémentée.


## Parties en ligne (première version serveur)

- Le lancement est réservé à l'hôte et exige au moins 4 joueurs ainsi que tous les humains prêts.
- Les rôles sont attribués côté serveur et le joueur ne reçoit que son propre rôle.
- Les tâches, sabotages, réparations, signalements et votes sont validés par le serveur.
- Les bots jouent une première boucle automatique (déplacements, tâches et actions selon leur équipe).
- Les salons et états de partie sont enregistrés dans game_rooms et game_sessions ; les événements sont conservés dans game_events.
- Les mises à jour sont diffusées par Server-Sent Events. Le client conserve la session de salon dans la session du navigateur pour pouvoir la restaurer après rechargement.

Pour activer la persistance et le lancement des parties, configurer DATABASE_URL puis appliquer tout le fichier database/schema.sql. Sans PostgreSQL, la création de salons de test reste disponible en mémoire, mais le démarrage de partie répond volontairement 503.
