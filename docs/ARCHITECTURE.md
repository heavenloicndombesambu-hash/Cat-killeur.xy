# Architecture technique de CAT KILLEUR

## Objectif
Construire un jeu de déduction sociale multijoueur original, avec un client web/mobile et un serveur qui reste l'autorité pour les parties, les rôles, les récompenses et les sauvegardes.

## État actuel vérifié
- Client web responsive dans client/, avec menu CAT KILLEUR, navigation et parcours de création/rejoindre un salon.
- Zone d'entraînement locale dans le navigateur : cour d'école dessinée en Canvas, personnage 2D, commandes tactiles et clavier, caméra centrée sur le personnage.
- Serveur HTTP Node.js natif dans server/index.js.
- Route GET /health.
- API de salons : lister les salons publics, créer un salon, consulter un salon et rejoindre avec un code.
- Validation serveur du pseudo, de la carte et de la capacité (4 à 20 joueurs).
- Bots de salon : quantité choisie par l’hôte et difficulté (facile, normal, difficile, impossible, démon). Les bots occupent les places réservées dès la création ; leur IA de jeu reste à développer.
- Tests automatisés couvrant le démarrage HTTP et le premier parcours de salon.

**Limites actuelles :** les salons sont conservés en mémoire et disparaissent au redémarrage du serveur. L'actualisation du salon est manuelle. Il n'y a pas encore de WebSocket/Socket.IO, de synchronisation automatique, de sortie individuelle du salon, de lancement de partie, de comptes, de base de données, de mouvement, de rôles ni de gameplay. Les bots existent dans les salons, mais ne se déplacent pas encore et ne prennent pas de décisions.

## Architecture cible
client/
  index.html
  styles.css
  app.js
server/
  index.js
  http/
  realtime/
  game/
  services/
database/
  migrations/
  schema/
assets/
  characters/
  maps/
  audio/
tests/
docs/

Les sous-dossiers sont une cible d'organisation : ils seront créés au moment où leur code sera nécessaire.

## Responsabilités

### Client
- Interface responsive, d'abord navigateur et mobile.
- Contrôles tactiles et clavier à définir.
- Affichage de l'état reçu du serveur ; le client ne décide jamais seul du résultat d'une partie.
- Ressources graphiques et audio séparées du code.

### Serveur
- Node.js pour HTTP et les API.
- Temps réel via Socket.IO ou WebSocket après validation de la solution et du coût d'hébergement.
- Validation serveur des salons, déplacements, actions, rôles, votes, victoires, monnaies et achats.
- Limitation de débit, validation des entrées et journalisation des actions sensibles.
- Les salons actuels sont un prototype en mémoire, pas une persistance.

### Données
- PostgreSQL pour les comptes et la progression persistante.
- Migrations versionnées et sauvegardes.
- Mots de passe hachés avec une fonction adaptée ; jamais stockés en clair.
- Secrets uniquement dans les variables d'environnement de l'hébergement.

## Ordre d'implémentation
1. Base HTTP, page d'accueil et tests de santé — réalisé.
2. Contrat de salons et première API HTTP — réalisé, sans temps réel.
3. Création, code d'invitation, entrée et consultation de salon — première version réalisée.
4. Synchronisation automatique de deux clients et reconnexion — à faire.
5. Prototype local de déplacement, caméra et cour d'école — ajouté, tests navigateur à faire.
6. Première carte multijoueur synchronisée — à faire.
6. Tâches, interactions, rôles et pouvoirs validés — à faire.
7. Sabotages, réunions, votes et conditions de victoire — à faire.
8. Comptes, PostgreSQL et progression — à faire.
9. Cataris, boutique, inventaire et passe — à faire.
10. Amis, groupes, messagerie et notifications — à faire.
11. Sécurité renforcée, tests mobiles/PC et déploiement — à faire.

Chaque étape doit être testée avant de passer à la suivante. Les fonctionnalités non testées restent indiquées comme « à faire ».

## Critères de qualité
- Pas de bouton décoratif présenté comme une fonctionnalité.
- Pas de fausse sauvegarde ni de données de démonstration présentées comme réelles.
- Pas de secret dans le dépôt.
- Tests automatisés pour les routes et règles importantes.
- Test multiclient obligatoire avant de déclarer le multijoueur opérationnel.
