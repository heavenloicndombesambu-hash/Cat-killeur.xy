# Comptes administrateurs

## Comment on devient admin

Deux créateurs, deux admins : **seules 2 personnes peuvent être admin avec
le code `7A3` dans leur pseudo**. Exemple : `Heaven7A3`, `Copain7A3`. Les
2 premiers comptes qui prennent le code gardent les places (ordre de
création/activation). Le rôle est reconnu à la création du compte, à la
connexion, au changement de pseudo et au démarrage du serveur, et il est
conservé en base (`accounts.is_admin`, `admin_source = 'code_7a3'`).

**Un admin garde son rôle même s'il change de pseudo**, y compris s'il
retire `7A3` de son pseudo : ça vaut pour les admins du code, les admins
nommés depuis le panneau et les admins de la liste `ADMIN_USERNAMES`
(tant que leur pseudo d'origine reste dans la liste). La place `7A3`
reste occupée par le compte : changer de pseudo ne libère pas la place
et ne permet pas à une 3e personne de la prendre.

Un admin peut aussi nommer un autre compte admin depuis le panneau
d'administration (et lui retirer le rôle), sans code dans le pseudo. Un
admin nommé depuis le panneau ne prend pas de place `7A3`.

## 🔒 La cellule pour la 3e personne

Si une **3e personne** met `7A3` dans son pseudo (création de compte,
connexion ou changement de pseudo) alors que les 2 places sont prises :

- elle n'est **pas** administrateur ;
- son compte part automatiquement en **cellule pendant 2 heures** :
  connexion et parties bloquées, sessions fermées ;
- elle voit un écran « Tu es en cellule » avec le temps restant et l'heure
  de sortie ;
- la mise en cellule est enregistrée dans `moderation_actions`
  (`cell_7a3`) et visible dans le panneau (badge 🔒 CELLULE).

Après les 2 heures, elle peut se reconnecter normalement avec le même
pseudo (sans être admin) et changer de pseudo. Retirer `7A3` ne raccourcit
pas la cellule. Si elle remet le code dans un nouveau pseudo alors que les
2 places sont toujours prises, elle repart en cellule. Un admin peut la
libérer avant la fin avec **DÉBANNIR** dans le panneau.

Les 2 admins légitimes ne peuvent jamais être mis en cellule par cette
règle, pas plus qu'un admin nommé depuis le panneau ou un pseudo exact de
`ADMIN_USERNAMES`.

## Libérer une place

- Changer de pseudo (même en retirant `7A3`) ne libère **pas** la place :
  l'admin garde son rôle et sa place.
- Un admin retire le rôle d'un admin du code depuis le panneau
  (**RETIRER ADMIN**) : c'est le seul moyen de libérer la place, et le
  compte retiré ne reprend pas la place tout seul avec le même pseudo.
- Désactiver le code (`ADMIN_CODE_7A3=off`) retire le rôle des admins du
  code ; retirer le pseudo d'origine de `ADMIN_USERNAMES` retire celui
  des admins de la liste.

## Ce que voit un admin

- Badge 👑 Administrateur dans le profil et les paramètres.
- **CATARIS infini (∞)** affiché dans le profil et les paramètres, et réel
  côté serveur : les achats en boutique ne sont jamais bloqués faute de
  Cataris et le solde n'est pas débité.
- Bouton **Panneau d'administration** (profil et paramètres) :
  - voir tous les comptes (Cataris, niveau, victoires/défaites, banni ou
    en cellule) ;
  - donner ou retirer des Cataris à un compte ;
  - bannir / débannir un compte (un compte banni ou en cellule ne peut
    plus se connecter, ses sessions sont fermées) ;
  - nommer / retirer un administrateur ;
  - voir les salons et parties en cours, supprimer un salon.
- Chaque action est vérifiée côté serveur (compte connecté + admin, sinon
  401/403), protégée par CSRF et limitation de débit, et enregistrée dans
  `moderation_actions` (et `currency_ledger` pour les Cataris).

## ⚠️ Sécurité du code 7A3

Avec la limite de 2 places et la cellule, un inconnu qui copie le code ne
devient plus admin : il finit en cellule. Reste un risque : si un inconnu
prend une des 2 places **avant** un des deux créateurs, il garde la place
jusqu'à ce qu'un admin la lui retire depuis le panneau.

Option plus sûre, sans changer le code : sur Render, dans le service
`cat-killeur-xy` → **Environment**, ajouter deux variables :

| KEY | VALUE |
|---|---|
| `ADMIN_USERNAMES` | les deux pseudos exacts, séparés par une virgule (ex. `Heaven7A3,Copain7A3`) |
| `ADMIN_CODE_7A3` | `off` |

Puis **Save, rebuild, and deploy**. Le code `7A3` seul ne suffit alors plus
(et plus de cellule) : seuls les deux pseudos exacts de la liste, et les
admins nommés depuis le panneau, sont admins.

Aucun mot de passe ni secret n'est à mettre dans le code ou dans GitHub :
les pseudos admin vivent uniquement dans les variables Render.

## Commandes admin supplémentaires

Le panneau d'administration contient aussi :

- **Statistiques** : comptes, joueurs en ligne, salons actifs, parties jouées.
- **Annonce** à tous les joueurs connectés et dans les salons en attente.
- **Détail d'un compte** : niveau, XP, victoires/défaites, dernière connexion,
  passe de combat, avertissements et inventaire (jamais le mot de passe).
- **XP / niveaux** : donner ou retirer de l'XP (500 XP = 1 niveau), appliqué
  aussi au passe de la saison en cours.
- **Objets** : offrir n'importe quel objet du catalogue, ou retirer un objet
  de l'inventaire (il est aussi déséquipé).
- **Passe premium** : débloquer ou verrouiller la piste premium d'un joueur.
- **Réinitialisation** : passe, progression, ou les deux (confirmation requise).
- **Avertissement** : message que le joueur voit à sa prochaine connexion.
- **Cellule réglable** : de 5 minutes à 7 jours, avec raison optionnelle ;
  la liste « Cellule et bannis » montre le temps restant et permet de libérer.
- **Salons** : lancer ou arrêter une partie, expulser un joueur, fermer ou
  supprimer un salon.

Toutes ces commandes sont revérifiées côté serveur (401 si non connecté,
403 si non-admin), protégées par CSRF et limitation de débit, et journalisées
dans `moderation_actions`. Un administrateur ne peut pas se bannir, se mettre
en cellule ni s'avertir lui-même, et on ne peut pas bannir ou mettre en
cellule un autre administrateur.
