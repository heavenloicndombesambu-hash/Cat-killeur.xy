# Politique de vérification

Chaque changement suit deux contrôles distincts avant d'être annoncé comme validé.

1. **Contrôle de cohérence** : relire le code ou le document, vérifier les chemins, les imports, les règles et les cas limites.
2. **Contrôle indépendant** : relire le résultat depuis GitHub après écriture et, pour le code, exécuter les tests ou commandes disponibles.

## Statuts autorisés

- **Créé** : le fichier ou la fonctionnalité a été ajouté.
- **Relu** : le contenu a été relu après création.
- **Testé** : une commande ou un test réel a été exécuté.
- **Validé** : les deux contrôles ont réussi et les tests pertinents sont passés.
- **À faire** : dépendance, test ou validation encore manquant.

Ne jamais confondre « fichier créé » avec « fonctionnalité opérationnelle ».


## État des fonctions persistantes — 22 décembre 2026

| Fonction | État du code | Dépendance / validation restante |
|---|---|---|
| Comptes, connexion et pseudo | Créé, relu | PostgreSQL, migration et tests réels |
| Boutique et inventaire | Créé, relu | PostgreSQL, migration et tests d'achat |
| Demandes d'amis | Créé, relu | PostgreSQL et tests entre deux comptes |
| Passe : saison active et affichage des 27 niveaux | Créé, relu | PostgreSQL et test des limites de calendrier |
| XP du passe et attribution après une partie | À faire | Nécessite le système de partie validé côté serveur |
| Réclamation des récompenses gratuites/Premium | À faire | Catalogue de récompenses et transactions serveur |
| Bots avec comportement de jeu | À faire | IA et logique de partie |

Le passe affiche une progression sauvegardée dans `battle_pass_progress`, mais aucun XP n'est attribué par le client. Les récompenses affichées sont des aperçus de conception : elles ne sont pas encore réclamables et ne doivent pas être présentées comme déjà gagnées.


## Salons — préparation des joueurs

- **Créé** : chaque joueur humain peut activer ou retirer son statut « prêt ».
- **Créé** : les bots sont indiqués prêts automatiquement.
- **Créé** : le serveur conserve le statut et le renvoie avec les données du salon.
- **Créé** : l'interface actualise aussi les changements de préparation des autres joueurs.
- **Test automatisé ajouté** : activation, mise à jour et refus d'un identifiant de joueur inconnu.
- **À valider** : résultat GitHub Actions en attente ; test manuel avec plusieurs navigateurs requis.
- **À faire** : lancement de partie. Le bouton « prêt » ne démarre volontairement pas une partie tant que les rôles, la synchronisation temps réel et les règles serveur ne sont pas implémentés.


## Salons — retrait d'un joueur par l'hôte

- **Créé** : l'hôte peut retirer un joueur humain ou un bot depuis la liste des joueurs.
- **Créé** : le serveur refuse cette action si elle vient d'un joueur non-hôte.
- **Créé** : l'hôte ne peut pas se retirer lui-même avec cette action.
- **Créé** : contrôle « RETIRER » affiché uniquement à l'hôte dans l'interface.
- **Test automatisé ajouté** : refus d'un non-hôte, retrait par l'hôte et protection contre l'auto-retrait.
- **À valider** : exécution GitHub Actions et test manuel multi-joueurs.


## Maintenance des sessions de salon — 22 décembre 2026

- **Créé** : un jeton aléatoire cryptographiquement fort est émis à chaque création ou entrée dans un salon.
- **Créé** : seul le hachage SHA-256 du jeton est conservé dans l'objet joueur côté serveur ; le jeton brut n'est retourné qu'au joueur concerné.
- **Créé** : les actions « prêt », « retirer » et « quitter » vérifient désormais le couple identifiant + jeton avec comparaison en temps constant.
- **Créé** : le client transmet le jeton dans les trois parcours d'entrée (création, code privé, liste publique).
- **Tests ajoutés** : refus d'un jeton absent ou incorrect et vérification que le hachage n'est pas exposé dans les données publiques.
- **À valider** : exécution GitHub Actions du commit de maintenance.
- **Toujours à faire** : les salons restent en mémoire et disparaissent au redémarrage ; aucune partie en temps réel, IA de bots, attribution de rôles ou tâches synchronisées n'est encore activée. La persistance des matchs nécessite les tables PostgreSQL et les transactions de partie.


## Moteur de partie — 22 décembre 2026

- **Créé** : moteur serveur isolé avec attribution secrète des équipes et rôles, distribution de tâches, conditions de victoire par tâches et par élimination, vote et rôle du Juge.
- **Créé** : endpoints protégés par jeton pour démarrer, consulter, déplacer, accomplir une tâche, saboter, réparer, signaler et voter.
- **Créé** : première boucle de bots avec déplacements, tâches et actions automatiques ; la probabilité d'action varie selon les cinq difficultés. Cette IA reste basique et ne simule pas encore une déduction sociale crédible.
- **Créé** : diffusion des mises à jour via Server-Sent Events, affichage de partie et commandes de déplacement dans le client.
- **Créé** : tables PostgreSQL de salons, parties, événements et historique ; restauration des salons/parties actives au démarrage.
- **Créé** : restauration de session dans le navigateur après rechargement.
- **Tests ajoutés** : tests unitaires du moteur de partie (rôles, tâches, déplacements, sabotage, réunion et bots).
- **À valider** : GitHub Actions pour la syntaxe et les tests.
- **Bloquant pour la persistance réelle** : configurer DATABASE_URL et appliquer database/schema.sql sur une base PostgreSQL. Sans cette base, les salons restent temporaires et le lancement d'une partie est refusé.
- **À faire ensuite** : pouvoirs individuels de tous les rôles selon les fiches validées, déplacements fluides continus, IA stratégique, synchronisation des positions plus fine, historique lié aux comptes, récompenses/XP de fin de match et tests multi-clients en conditions réelles.


## Accès au jeu et animations d'interface — 22 décembre 2026

- **Créé** : écran d'accueil du compte affiché avant le menu du jeu.
- **Créé** : connexion et création de compte proposées dès l'arrivée sur le site.
- **Créé** : le client bloque l'accès aux menus de jeu tant qu'aucune session de compte n'est active.
- **Créé** : le serveur refuse également la création et la rejoindre d'un salon sans compte authentifié.
- **Créé** : premières animations d'interface (apparition des vues et cartes, mascottes flottantes, étoiles animées, transitions des boutons), avec prise en compte de la préférence de réduction des animations.
- **À faire / bloquant** : les comptes ne peuvent réellement fonctionner qu'après configuration de PostgreSQL et application de `database/schema.sql`. Sans `DATABASE_URL`, l'écran de compte s'affiche mais les inscriptions et connexions sont refusées par le serveur.
- **À faire** : animations de gameplay complètes (marche image par image, jetpacks, actions de rôle, sabotage, tâches, réunions, effets de carte et cinématiques). Les animations d'interface ajoutées ne signifient pas que ces animations de gameplay sont terminées.
- **À valider** : tests automatiques et vérification sur iPhone après déploiement.


## Comptes persistants et rendu de jeu — 23 décembre 2026

- **Code ajouté** : au démarrage du serveur, le schéma `database/schema.sql` est appliqué automatiquement si `DATABASE_URL` est disponible. Les sessions expirées sont nettoyées.
- **Code existant consolidé** : mots de passe hachés avec scrypt, sessions serveur en cookie HttpOnly, renouvellement par reconnexion, profils PostgreSQL, inventaire, achats, demandes d'amis, progression du passe et historique des matchs.
- **Progression ajoutée** : une partie terminée crédite 100 XP en cas de victoire et 50 XP en cas de défaite, et met à jour les statistiques et l'XP du passe une seule fois par compte et par match.
- **Identité des salons** : le pseudo affiché dans un salon est maintenant celui du compte authentifié, pas une valeur libre envoyée par le navigateur.
- **Graphismes ajoutés/améliorés** : rendu Canvas 2D, personnage chat animé, personnage vache animé, caméra avec suivi doux, commandes maintenues pour se déplacer, décors distincts pour l'école, l'hôtel et le monde sous-marin, éléments de décor et effets d'ambiance.
- **Limite de validation** : le code est poussé sur GitHub, mais les comptes ne peuvent pas encore être testés en production tant que `DATABASE_URL` n'est pas configurée. Aucun compte réel ne doit être créé avant cette étape.
- **À tester** : migration PostgreSQL sur une vraie base, inscription/connexion/déconnexion sur iPhone, reprise de session après fermeture du navigateur, sauvegarde de profil et achats, deux joueurs humains dans une même partie, fluidité et lisibilité des graphismes en paysage.
- **À faire** : sprites finaux dessinés par un artiste, animations de rôles et de tâches, effets de particules plus avancés, collision avec les décors, cartes complètes et tests multijoueurs approfondis.


## Pouvoirs de rôle — 23 décembre 2026

- **Infirmier — créé** : diagnostic d'un joueur vivant à proximité (220 unités), basé sur les événements récents des 60 dernières secondes. Le diagnostic ne révèle jamais son rôle. Recharge : 45 secondes.
- **Hologramme — créé** : projection temporaire qui suit un trajet court prédéfini, visible dans le rendu de partie et sans interaction. Durée : 9 secondes. Recharge : 60 secondes.
- **Protection — existant** : Médecin et Protecteur peuvent protéger une cible proche pendant 20 secondes ; recharge de 60 secondes.
- **Détective — existant** : inspection proche qui révèle uniquement l'équipe, avec recharge de 35 secondes.
- **Tests ajoutés** : diagnostic sans révélation de rôle, recharge de l'Infirmier, projection et expiration de l'Hologramme.
- **À valider** : exécution des nouveaux tests dans GitHub Actions et test réel sur plusieurs clients. Le commit le plus récent n'a pas encore de résultat CI visible.
- **Déploiement** : Render n'a pas encore affiché de déploiement contenant ces commits ; ces pouvoirs ne sont donc pas annoncés comme disponibles sur le site en ligne.


## Pouvoirs supplémentaires — 23 décembre 2026

- **Shérif — code ajouté** : peut tenter d'éliminer un joueur proche. Si la cible appartient à l'équipe des méchants, elle est éliminée ; sinon, le Shérif est éliminé à sa place. Le serveur valide l'équipe, la portée, la protection et l'état de la partie.
- **Juge — correction ajoutée** : son double vote est utilisable une seule fois par partie, et non à chaque réunion.
- **Tests unitaires ajoutés** : tir correct du Shérif, erreur du Shérif et consommation unique du double vote du Juge.
- **Interface ajoutée** : les cibles proches sont proposées au Shérif avec un avertissement sur le risque de tir incorrect.
- **À valider** : les tests automatiques de ces derniers commits n'ont pas encore fourni de résultat GitHub Actions. Aucun test sur un iPhone réel n'a été exécuté.
- **À déployer** : ces derniers commits sont plus récents que le déploiement Render confirmé précédent ; attendre la confirmation d'un déploiement avant de dire que le pouvoir du Shérif est disponible en ligne.


## Pouvoirs de l'ensemble des rôles — 23 décembre 2026

- **Équipier** : accomplit les tâches de l'équipe des gentils.
- **Détective** : inspecte un joueur proche et découvre son équipe (35 s).
- **Médecin / Protecteur** : protège une cible proche pendant 20 s (60 s).
- **Ingénieur** : passage technique vers une autre zone (45 s).
- **Juge** : double vote consommé une seule fois par partie.
- **Shérif** : peut tirer sur un méchant ; s'il vise un innocent, il est éliminé.
- **Scientifique** : consulte la dernière trace de déplacement d'une cible proche (45 s).
- **Infirmier** : diagnostic des événements récents sans révéler le rôle (45 s).
- **Tueur classique** : élimination à courte portée (25 s).
- **Métamorphe** : prend temporairement le pseudo d'un autre joueur (15 s d'effet, 50 s de recharge).
- **Ninja** : devient invisible aux autres pendant 8 s (45 s).
- **Sniper** : la flèche désigne une cible aléatoire ; le joueur choisit ensuite de tirer ou non. Portée augmentée.
- **Hologramme** : crée une projection temporaire (9 s, 60 s).
- **Dodo** : gagne s'il est éliminé lors d'un vote.
- **Pélican** : possède deux vies, peut avaler un joueur sans laisser de corps (20 s) et gagne s'il devient le dernier survivant.
- **Mentaliste** : réservé aux parties comptant plus de cinq humains ; dispose de trois essais au total, sans recharge ; deux erreurs l'éliminent.
- **Death Note** : élimination à portée étendue, recharge de 90 s.
- **Voleur** : copie le rôle d'un joueur proche pendant 30 s ; pas de recharge pour utiliser ses pouvoirs copiés.
- **Tests automatiques** : le workflow GitHub Actions du commit `a2dd3ab86d4cbd9c3190b95eaae7aa0076b6feb7` a terminé avec succès (vérification de syntaxe et `npm test`). Les rôles doivent encore être testés en parties réelles à plusieurs joueurs.
- **Limites connues** : les bots n'exploitent pas encore intelligemment tous les pouvoirs ; l'équilibrage des chances d'attribution et les animations spécifiques à chaque pouvoir restent à approfondir.

## Rôles Inspecteur, Journaliste et Faussaire — 26 décembre 2026

Décision de Heaven-Loïc : garder les 6 rôles déjà codés (Juge, Médecin, Ingénieur, Scientifique, Sniper, Dodo) et ajouter les 3 rôles validés manquants. Aucun code existant supprimé.

- **Inspecteur (gentil) — créé** : audit d'un joueur proche (220 unités) : nombre de tâches réellement terminées / total, et si une tâche a été terminée dans les 60 dernières secondes. Ne révèle ni rôle ni équipe. Recharge : 45 secondes.
- **Journaliste (gentil) — créé** : scoop sur un joueur proche (300 unités) : publie un article visible par tous indiquant la zone de la carte (nord/sud, est/ouest) où le joueur a été aperçu. Ne révèle ni rôle ni équipe. Recharge : 60 secondes.
- **Faussaire (méchant) — créé** : fausse preuve sur un joueur proche (220 unités) : pendant 30 secondes, l'inspection du Détective le montre dans l'équipe des méchants. Recharge : 60 secondes. Le Voleur peut aussi copier ce pouvoir.
- **Correction additive** : l'endpoint pouvoir transmet désormais `guessRole` au moteur (le Mentaliste ne pouvait pas deviner via l'API).
- **Bots** : les bots gentils font leurs tâches et les bots méchants éliminent, donc les 3 nouveaux rôles sont joués par les bots comme les autres ; ils n'utilisent pas encore leurs pouvoirs spécifiques intelligemment (limite déjà connue).
- **Tests automatiques** : 4 tests ajoutés (audit, scoop public sans révélation, fausse preuve contre le Détective, refus d'un gentil). `npm run check` OK, `npm test` : 33/33 réussis.
- **À valider** : test en partie réelle à plusieurs joueurs et équilibrage des recharges. Rien n'a été poussé sur GitHub à cette étape.

## 26 décembre 2026 — phases restantes terminées en local (non poussé)
- Collisions avec les décors (19 obstacles), tâches localisées à terminer sur place, corps positionnés et dessinés.
- Bots : objectifs, pouvoirs, signalement des corps, votes selon indices publics, éliminations à portée/cooldown uniquement.
- Mode invité multijoueur sans compte ni base : créer/rejoindre par code/lancer une vraie partie ; spectateurs lecture seule ; invitations entre amis (compte requis).
- Sécurité : CSRF par en-tête, limitation de débit par IP, en-têtes de sécurité.
- Passe de combat réclamable (Cataris/objets), classement public, boutique par catégories (skins/animaux/accessoires/décorations), réglages sauvegardés.
- Client : invité sans compte forcé, réglages réels, classement, invitations, spectateur, animation de marche, marqueurs de tâches/corps/obstacles, navigation mobile complète.
- Vérifié : `npm run check` OK, `npm test` 43/43, parcours HTTP réel à deux invités + spectateur sans base.
- Reste : raccorder `DATABASE_URL` sur Render avec le créateur (docs/DATABASE_SETUP.md), tester les chemins base en production, vraie partie à plusieurs humains, sprites finaux.

## 2026-12-27 — Canvas gris-vert, qualité, joystick, plein écran
- Cause du canvas vide : `gameVisualPlayers` n'était jamais déclaré ; `renderOnlineGame` plantait sur `.clear()` avant de lancer l'animation. Déclarations ajoutées, boucle reprogrammée avant le dessin, polyfill `roundRect`, correction de l'appel `drawCow` des bots.
- Palette bleu/violet/cyan, salles colorées nommées, obstacles dessinés avec étiquettes, noms en pastilles, couleurs par joueur, tâches/corps marqués, mini-carte, barre de progression, écran de rôle, bannière de réunion.
- Joystick virtuel tactile (diagonales, validé serveur), boutons contextuels UTILISER/SIGNALER/ÉLIMINER/RÉPARER, flèches et clavier conservés.
- Plein écran : bouton ⛶ (Fullscreen API), manifest PWA `display:fullscreen`, métas iOS. Limite iOS Safari : le vrai plein écran sans barre d'adresse passe par « Sur l'écran d'accueil ».
- Vérifié : `npm run check` OK, 47/47 tests, preuve de rendu par contexte canvas enregistreur (1538 fillRect, 54 couleurs), parcours invité local 10 joueurs + déplacement diagonal 200, manifest/icône servis en 200. Reste à vérifier sur iPhone réel après accord de push.
