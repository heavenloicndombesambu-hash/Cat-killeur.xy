# Architecture technique de CAT KILLEUR

## Objectif

Construire un jeu de déduction sociale multijoueur original, avec un client web/mobile et un serveur qui reste l'autorité pour les parties, les rôles, les récompenses et les sauvegardes.

## État vérifié du dépôt

- Client statique dans `client/`.
- Serveur HTTP Node.js dans `server/index.js`.
- Route `GET /health` et service des fichiers du client.
- Modules natifs de Node.js ; aucune dépendance externe nécessaire pour cette base.
- Tests automatisés dans `tests/`.

Cette base n'est pas encore un jeu : aucun salon, compte, mouvement synchronisé, rôle, tâche, vote ou système de sauvegarde n'est implémenté.

## Architecture cible

```text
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
```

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

### Données
- PostgreSQL pour les comptes et la progression persistante.
- Migrations versionnées et sauvegardes.
- Mots de passe hachés avec une fonction adaptée ; jamais stockés en clair.
- Secrets uniquement dans les variables d'environnement de l'hébergement.

## Ordre d'implémentation

1. Base HTTP, page d'accueil et tests de santé.
2. Contrat de salons et première connexion temps réel.
3. Création, code d'invitation, entrée et sortie de salon.
4. Synchronisation de deux clients et reconnexion.
5. Déplacement, caméra et première carte jouable.
6. Tâches, interactions, rôles et pouvoirs validés.
7. Sabotages, réunions, votes et conditions de victoire.
8. Comptes, PostgreSQL et progression.
9. Cataris, boutique, inventaire et passe.
10. Amis, groupes, messagerie et notifications.
11. Sécurité renforcée, tests mobiles/PC et déploiement.

Chaque étape doit être testée avant de passer à la suivante. Les fonctionnalités non testées restent indiquées comme « à faire ».

## Critères de qualité

- Pas de bouton décoratif présenté comme une fonctionnalité.
- Pas de fausse sauvegarde ni de données de démonstration présentées comme réelles.
- Pas de secret dans le dépôt.
- Tests automatisés pour les routes et règles importantes.
- Test multiclient obligatoire avant de déclarer le multijoueur opérationnel.
