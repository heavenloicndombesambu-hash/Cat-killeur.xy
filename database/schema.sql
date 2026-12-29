-- Schéma PostgreSQL initial de CAT KILLEUR.
-- À appliquer après configuration de DATABASE_URL sur le serveur.
-- Les mots de passe doivent être hachés côté serveur avec Argon2id.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  username VARCHAR(18) NOT NULL,
  username_normalized VARCHAR(18) NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_login_at TIMESTAMPTZ,
  is_banned BOOLEAN NOT NULL DEFAULT FALSE,
  ban_reason TEXT,
  banned_until TIMESTAMPTZ,
  CONSTRAINT username_length CHECK (char_length(username) BETWEEN 1 AND 18),
  CONSTRAINT username_trimmed CHECK (username = btrim(username))
);

CREATE TABLE IF NOT EXISTS player_profiles (
  account_id UUID PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  cataris BIGINT NOT NULL DEFAULT 0 CHECK (cataris >= 0),
  xp BIGINT NOT NULL DEFAULT 0 CHECK (xp >= 0),
  level INTEGER NOT NULL DEFAULT 1 CHECK (level >= 1),
  equipped_skin_id TEXT,
  wins INTEGER NOT NULL DEFAULT 0 CHECK (wins >= 0),
  losses INTEGER NOT NULL DEFAULT 0 CHECK (losses >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS shop_items (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  rarity TEXT NOT NULL CHECK (rarity IN ('Rare','Épique','Légendaire')),
  price_cataris BIGINT NOT NULL CHECK (price_cataris >= 0),
  description TEXT NOT NULL,
  is_available BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Personnalisation du compte : animal, accessoire, decoration de salon et reglages.
-- ALTER ... IF NOT EXISTS : sans danger si le schema est reapplique a chaque demarrage.
ALTER TABLE player_profiles ADD COLUMN IF NOT EXISTS equipped_pet_id TEXT;
ALTER TABLE player_profiles ADD COLUMN IF NOT EXISTS equipped_accessory_id TEXT;
ALTER TABLE player_profiles ADD COLUMN IF NOT EXISTS lobby_decoration_id TEXT;
ALTER TABLE player_profiles ADD COLUMN IF NOT EXISTS settings JSONB NOT NULL DEFAULT '{}'::jsonb;

-- Categories de boutique : skin (defaut, objets existants), pet, accessory, decoration.
ALTER TABLE shop_items ADD COLUMN IF NOT EXISTS category TEXT NOT NULL DEFAULT 'skin';
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'shop_items_category_check') THEN
    ALTER TABLE shop_items ADD CONSTRAINT shop_items_category_check
      CHECK (category IN ('skin','pet','accessory','decoration'));
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS player_inventory (
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  item_id TEXT NOT NULL REFERENCES shop_items(id),
  acquired_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  source TEXT NOT NULL DEFAULT 'purchase',
  PRIMARY KEY (account_id, item_id)
);

CREATE TABLE IF NOT EXISTS friend_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sender_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  receiver_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','rejected','cancelled')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (sender_id <> receiver_id),
  UNIQUE (sender_id, receiver_id)
);

CREATE TABLE IF NOT EXISTS battle_pass_progress (
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  season_id TEXT NOT NULL,
  xp INTEGER NOT NULL DEFAULT 0 CHECK (xp >= 0),
  level INTEGER NOT NULL DEFAULT 1 CHECK (level BETWEEN 1 AND 27),
  premium_unlocked BOOLEAN NOT NULL DEFAULT FALSE,
  claimed_free_levels INTEGER[] NOT NULL DEFAULT '{}',
  claimed_premium_levels INTEGER[] NOT NULL DEFAULT '{}',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (account_id, season_id)
);

CREATE TABLE IF NOT EXISTS currency_ledger (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  amount BIGINT NOT NULL CHECK (amount <> 0),
  reason TEXT NOT NULL,
  reference_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS moderation_actions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id UUID REFERENCES accounts(id),
  target_id UUID REFERENCES accounts(id) ON DELETE CASCADE,
  action TEXT NOT NULL CHECK (action IN ('ban','unban','grant_cataris','gift_item','grant_admin','revoke_admin','cell_7a3','grant_xp','remove_item','reset_progress','set_premium','warn','cell_admin','announce','room_close','room_kick','room_start','room_stop','chat_report','auto_warn','auto_cell')),
  reason TEXT,
  metadata JSONB NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS friend_requests_receiver_status_idx
  ON friend_requests(receiver_id, status);
CREATE INDEX IF NOT EXISTS currency_ledger_account_created_idx
  ON currency_ledger(account_id, created_at DESC);
CREATE INDEX IF NOT EXISTS moderation_actions_target_created_idx
  ON moderation_actions(target_id, created_at DESC);

CREATE TABLE IF NOT EXISTS account_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS account_sessions_account_idx ON account_sessions(account_id);
CREATE INDEX IF NOT EXISTS account_sessions_expiry_idx ON account_sessions(expires_at);

INSERT INTO shop_items(id,name,rarity,price_cataris,description) VALUES
('roi-solaire','Roi solaire','Légendaire',20000,'Armure ivoire et or, cape rouge profond et couronne solaire.'),
('gardien-abysses','Gardien des abysses','Épique',15000,'Combinaison bleu nuit, hublot lumineux et bulles.'),
('dragon-jade','Dragon de jade','Légendaire',0,'Écailles vert jade, cornes sculptées et fumée légère.'),
('astronaute-nebuleuse','Astronaute nébuleuse','Épique',700000,'Combinaison violette et visière étoilée.'),
('samourai-ecarlate','Samouraï écarlate','Légendaire',1000000,'Armure rouge sombre et ruban animé.'),
('sorcier-lucioles','Sorcier des lucioles','Épique',207,'Cape bleu pétrole, chapeau et lucioles.'),
('chevalier-cristal','Chevalier de cristal','Légendaire',25000,'Plastron translucide et reflets cyan.'),
('ninja-nocturne','Ninja nocturne','Épique',200,'Tenue anthracite et foulard violet.'),
('botaniste-lunaire','Botaniste lunaire','Rare',500,'Salopette sauge et sac de graines.'),
('dj-neon','DJ néon','Épique',3000,'Casque audio et veste rose électrique.'),
('explorateur-jungle','Explorateur jungle','Rare',1200,'Chapeau, sac d''expédition et foulard vert.'),
('prince-marees','Prince des marées','Épique',8000,'Cape turquoise et coquillage royal.'),
('cyber-samourai','Cyber samouraï','Légendaire',60000,'Armure graphite et lignes magenta.'),
('detective-vintage','Détective vintage','Rare',900,'Manteau noisette, casquette et loupe.'),
('champion-etoiles','Champion des étoiles','Épique',5000,'Veste sportive bleue et médailles.'),
('gardien-recoltes','Gardien des récoltes','Rare',700,'Cape automnale et couronne de glands.'),
('alchimiste-dore','Alchimiste doré','Épique',12000,'Tablier brodé, fioles et gants dorés.'),
('yeti-neiges','Yéti des neiges','Épique',4000,'Fourrure blanche stylisée et écharpe cyan.'),
('gardien-temple','Gardien du temple','Légendaire',10000,'Tunique sable et ornements turquoise.'),
('patissier-nuage','Pâtissier nuage','Rare',200,'Veste pastel et toque crème.'),
('pharaon-solaire','Pharaon solaire','Légendaire',6000,'Coiffe lapis-lazuli et bijoux dorés.'),
('esprit-aurores','Esprit des aurores','Légendaire',18000,'Cape cyan-violet et couronne lumineuse.')
ON CONFLICT (id) DO UPDATE SET
  name=EXCLUDED.name, rarity=EXCLUDED.rarity,
  price_cataris=EXCLUDED.price_cataris, description=EXCLUDED.description,
  is_available=TRUE;


-- 20 skins supplementaires de la boutique (chat pirate, vampire, ange, etc.).
INSERT INTO shop_items(id,name,rarity,price_cataris,description,category,is_available) VALUES
('capitaine-pirate','Capitaine pirate','Épique',4500,'Chapeau de pirate, cache-œil et trésor de Cataris.','skin',TRUE),
('vampire-minuit','Vampire de minuit','Épique',6000,'Cape noire, col relevé et petites dents pointues.','skin',TRUE),
('ange-gardien','Ange gardien','Légendaire',15000,'Auréole dorée, ailes blanches et lumière douce.','skin',TRUE),
('demon-gentil','Démon gentil','Épique',5500,'Cornes rouges et sourire malicieux, costume de chat démon.','skin',TRUE),
('roi-glaces','Roi des glaces','Légendaire',18000,'Couronne de glace, cape givrée et flocons scintillants.','skin',TRUE),
('pompier-hero','Pompier héros','Rare',1500,'Casque rouge, veste de secours et courage de chat.','skin',TRUE),
('policier-chat','Policier chat','Rare',1800,'Casquette bleue, badge doré et regard qui veille.','skin',TRUE),
('docteur-miaou','Docteur Miaou','Rare',1600,'Blouse blanche, croix rouge et stéthoscope.','skin',TRUE),
('cowboy-desert','Cow-boy du désert','Rare',1400,'Chapeau de cow-boy, foulard rouge et bottes de sable.','skin',TRUE),
('super-chat','Super Chat','Légendaire',25000,'Masque de héros, cape rouge et emblème patte.','skin',TRUE),
('citrouille-halloween','Citrouille d''Halloween','Épique',3500,'Chapeau citrouille, sourire lumineux et feuilles d''automne.','skin',TRUE),
('pere-noel','Père Noël','Épique',4000,'Bonnet rouge, barbe blanche et hotte de cadeaux.','skin',TRUE),
('robot-cataris','Robot Cataris','Épique',8000,'Antenne lumineuse, yeux cyan et plaque métallique.','skin',TRUE),
('ninja-dore','Ninja doré','Légendaire',30000,'Tenue noire et or, bandeau royal et shuriken doré.','skin',TRUE),
('sirene-lagon','Sirène du lagon','Épique',7000,'Diadème de perles, écailles turquoise et coquillages.','skin',TRUE),
('fantome-brouillard','Fantôme du brouillard','Rare',2200,'Voile translucide, yeux doux et brume légère.','skin',TRUE),
('licorne-arc-en-ciel','Licorne arc-en-ciel','Légendaire',22000,'Corne dorée, crinière arc-en-ciel et étoiles.','skin',TRUE),
('dino-jurassique','Dino jurassique','Épique',6500,'Crête de dinosaure en costume et écailles vertes.','skin',TRUE),
('abeille-miel','Abeille miel','Rare',1100,'Antennes jaunes, rayures noires et ailes translucides.','skin',TRUE),
('renard-feu','Renard de feu','Épique',5000,'Petites oreilles de renard en costume, pelage orange et flamme douce.','skin',TRUE)
ON CONFLICT (id) DO UPDATE SET
  name=EXCLUDED.name, rarity=EXCLUDED.rarity,
  price_cataris=EXCLUDED.price_cataris, description=EXCLUDED.description,
  category=EXCLUDED.category, is_available=TRUE;

-- Skins divins ultra rares : prix exacts demandes, jamais en promo du jour.
INSERT INTO shop_items(id,name,rarity,price_cataris,description,category,is_available) VALUES
('hades','Hadès','Divine',50000000,'Dieu des enfers : armure obsidienne gravee, flammes bleues et violettes, aura sombre.','skin',TRUE),
('zeus','Zeus','Divine',700000000,'Dieu de la foudre : armure d''or celeste, eclairs dores et aura divine.','skin',TRUE)
ON CONFLICT (id) DO UPDATE SET
  name=EXCLUDED.name, rarity=EXCLUDED.rarity,
  price_cataris=EXCLUDED.price_cataris, description=EXCLUDED.description,
  category=EXCLUDED.category, is_available=TRUE;

-- Animaux, accessoires et decorations de salon achetables en Cataris.
INSERT INTO shop_items(id,name,rarity,price_cataris,description,category,is_available) VALUES
('pet-lapin-neige','Lapin des neiges','Rare',800,'Petit lapin blanc qui te suit partout dans le salon.','pet',TRUE),
('pet-chat-robot','Chat robot','Épique',2500,'Chat mécanique aux yeux lumineux, il ronronne en binaire.','pet',TRUE),
('pet-dragonnet-jade','Dragonnet de jade','Légendaire',6000,'Bébé dragon vert jade qui souffle de minuscules étincelles.','pet',TRUE),
('accessoire-chapeau-melon','Chapeau melon','Rare',400,'Chapeau melon élégant pour chats détectives.','accessory',TRUE),
('accessoire-lunettes-etoile','Lunettes étoile','Épique',1500,'Lunettes en forme d''étoiles, parfaites pour briller.','accessory',TRUE),
('accessoire-couronne-papier','Couronne en papier','Rare',300,'Couronne pliée maison, roi du salon pour pas cher.','accessory',TRUE),
('deco-guirlande-lumineuse','Guirlande lumineuse','Rare',500,'Guirlande de petites lumières pour ton salon.','decoration',TRUE),
('deco-tapis-royal','Tapis royal','Épique',2000,'Grand tapis rouge et or au centre du salon.','decoration',TRUE),
('deco-fontaine-cataris','Fontaine de Cataris','Légendaire',8000,'Fontaine scintillante aux couleurs des Cataris.','decoration',TRUE)
ON CONFLICT (id) DO UPDATE SET
  name=EXCLUDED.name, rarity=EXCLUDED.rarity,
  price_cataris=EXCLUDED.price_cataris, description=EXCLUDED.description,
  category=EXCLUDED.category, is_available=TRUE;

-- Recompenses du passe de combat : prix 0 et is_available=FALSE (jamais vendues,
-- uniquement obtenues via POST /api/pass/claim). Piste gratuite : les niveaux
-- multiples de 3 donnent des Cataris, sauf 5 (lapin) et 27 (roi couronne).
INSERT INTO shop_items(id,name,rarity,price_cataris,description,category,is_available)
SELECT 'pass-free-' || n,
  CASE WHEN n = 5 THEN 'Lapin de combat'
       WHEN n = 27 THEN 'Roi couronné'
       ELSE 'Badge de saison niveau ' || n END,
  CASE WHEN n = 27 THEN 'Légendaire' WHEN n = 5 THEN 'Épique' ELSE 'Rare' END,
  0,
  'Récompense de la piste gratuite du passe de combat (niveau ' || n || '). Non vendue en boutique.',
  CASE WHEN n = 5 THEN 'pet' ELSE 'accessory' END,
  FALSE
FROM generate_series(1,27) AS n
WHERE n = 5 OR n = 27 OR n % 3 <> 0
ON CONFLICT (id) DO UPDATE SET
  name=EXCLUDED.name, rarity=EXCLUDED.rarity, price_cataris=0,
  description=EXCLUDED.description, category=EXCLUDED.category, is_available=FALSE;

-- Piste premium : un objet dedie par niveau (skin aux multiples de 3,
-- accessoire sinon, couronne royale exclusive au niveau 27).
INSERT INTO shop_items(id,name,rarity,price_cataris,description,category,is_available)
SELECT 'pass-premium-' || n,
  CASE WHEN n = 27 THEN 'Couronne royale exclusive'
       WHEN n % 3 = 0 THEN 'Skin saisonnier niveau ' || n
       ELSE 'Accessoire cosmétique niveau ' || n END,
  CASE WHEN n = 27 OR n % 3 = 0 THEN 'Légendaire' ELSE 'Épique' END,
  0,
  'Récompense de la piste premium du passe de combat (niveau ' || n || '). Non vendue en boutique.',
  CASE WHEN n % 3 = 0 AND n <> 27 THEN 'skin' ELSE 'accessory' END,
  FALSE
FROM generate_series(1,27) AS n
ON CONFLICT (id) DO UPDATE SET
  name=EXCLUDED.name, rarity=EXCLUDED.rarity, price_cataris=0,
  description=EXCLUDED.description, category=EXCLUDED.category, is_available=FALSE;


-- Salons, parties et événements : sauvegarde serveur PostgreSQL.
CREATE TABLE IF NOT EXISTS game_rooms (
  code CHAR(6) PRIMARY KEY,
  state JSONB NOT NULL,
  status TEXT NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting','playing','finished')),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL DEFAULT now() + interval '24 hours'
);
CREATE INDEX IF NOT EXISTS game_rooms_status_updated_idx ON game_rooms(status,updated_at DESC);
CREATE TABLE IF NOT EXISTS game_sessions (
  id UUID PRIMARY KEY,
  room_code CHAR(6) NOT NULL REFERENCES game_rooms(code) ON DELETE CASCADE,
  state JSONB NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('playing','finished')),
  winner TEXT CHECK (winner IN ('good','evil','neutral') OR winner IS NULL),
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS game_sessions_room_idx ON game_sessions(room_code,started_at DESC);
CREATE TABLE IF NOT EXISTS game_events (
  id UUID PRIMARY KEY,
  game_id UUID NOT NULL REFERENCES game_sessions(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL,
  payload JSONB NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS game_events_game_created_idx ON game_events(game_id,created_at);
CREATE TABLE IF NOT EXISTS match_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  game_id UUID NOT NULL REFERENCES game_sessions(id) ON DELETE CASCADE,
  account_id UUID REFERENCES accounts(id) ON DELETE SET NULL,
  player_name TEXT NOT NULL,
  role_name TEXT NOT NULL,
  team TEXT NOT NULL CHECK (team IN ('good','evil','neutral')),
  won BOOLEAN NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS match_history_account_created_idx ON match_history(account_id,created_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS match_history_game_account_unique ON match_history(game_id,account_id) WHERE account_id IS NOT NULL;

-- Comptes administrateurs : jamais admin par defaut. Le premier admin est
-- designe par la variable d'environnement ADMIN_USERNAMES (voir docs/ADMIN.md),
-- ensuite un admin peut en nommer d'autres depuis le panneau d'administration.
ALTER TABLE accounts ADD COLUMN IF NOT EXISTS is_admin BOOLEAN NOT NULL DEFAULT FALSE;
-- Origine du role admin : 'code_7a3' (une des 2 places du code dans le
-- pseudo), 'panel' (nomme depuis le panneau), 'listed' (ADMIN_USERNAMES).
-- Un admin garde son role meme s'il change de pseudo (y compris sans 7A3)
-- et sa place 7A3 reste occupee jusqu'a un retrait explicite du panneau.
ALTER TABLE accounts ADD COLUMN IF NOT EXISTS admin_source TEXT;
ALTER TABLE accounts ADD COLUMN IF NOT EXISTS admin_code_since TIMESTAMPTZ;
-- Pseudo exact pour lequel la cellule 7A3 a deja ete imposee : apres les
-- 2 heures, ce pseudo peut se reconnecter normalement (sans etre admin).
ALTER TABLE accounts ADD COLUMN IF NOT EXISTS admin_code_cell_for TEXT;
-- Pseudo d'origine (normalise) qui a donne le role via ADMIN_USERNAMES :
-- le compte garde son role apres un changement de pseudo tant que ce
-- pseudo d'origine reste dans la liste.
ALTER TABLE accounts ADD COLUMN IF NOT EXISTS admin_listed_username TEXT;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'accounts_admin_source_check') THEN
    ALTER TABLE accounts ADD CONSTRAINT accounts_admin_source_check
      CHECK (admin_source IS NULL OR admin_source IN ('code_7a3','panel','listed'));
  END IF;
END $$;

-- Actions de moderation : ban/unban/cataris, nomination admin, signalements
-- automatiques des bots (chat_report), avertissements et cellule automatiques.
ALTER TABLE moderation_actions ALTER COLUMN target_id DROP NOT NULL;
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'moderation_actions_action_check'
      AND pg_get_constraintdef(oid) NOT LIKE '%chat_report%'
  ) THEN
    ALTER TABLE moderation_actions DROP CONSTRAINT moderation_actions_action_check;
    ALTER TABLE moderation_actions ADD CONSTRAINT moderation_actions_action_check
      CHECK (action IN ('ban','unban','grant_cataris','gift_item','grant_admin','revoke_admin','cell_7a3','grant_xp','remove_item','reset_progress','set_premium','warn','cell_admin','announce','room_close','room_kick','room_start','room_stop','chat_report','auto_warn','auto_cell'));
  END IF;
END $$;

-- Avertissements envoyes par un administrateur, lus par le joueur a sa
-- prochaine connexion (jamais de mot de passe ni de donnee sensible ici).
CREATE TABLE IF NOT EXISTS account_warnings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  actor_id UUID REFERENCES accounts(id) ON DELETE SET NULL,
  message TEXT NOT NULL CHECK (char_length(message) BETWEEN 1 AND 300),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  read_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS account_warnings_unread_idx
  ON account_warnings(account_id, created_at DESC) WHERE read_at IS NULL;

-- Invitations entre amis vers un salon (expiration 30 minutes cote serveur).
-- Pas de cle etrangere sur room_code : un salon cree pendant une panne de base
-- doit pouvoir recevoir des invitations ensuite.
CREATE TABLE IF NOT EXISTS room_invitations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_code CHAR(6) NOT NULL,
  from_account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  to_account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL DEFAULT now() + interval '30 minutes',
  CHECK (from_account_id <> to_account_id),
  UNIQUE (room_code, from_account_id, to_account_id)
);
CREATE INDEX IF NOT EXISTS room_invitations_to_account_idx
  ON room_invitations(to_account_id, expires_at DESC);

-- Bases creees avant l'arrivee des roles neutres : remplace la contrainte
-- winner si elle n'autorise pas encore 'neutral' (idempotent).
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'game_sessions_winner_check'
      AND pg_get_constraintdef(oid) NOT LIKE '%neutral%'
  ) THEN
    ALTER TABLE game_sessions DROP CONSTRAINT game_sessions_winner_check;
    ALTER TABLE game_sessions ADD CONSTRAINT game_sessions_winner_check
      CHECK (winner IN ('good','evil','neutral') OR winner IS NULL);
  END IF;
END $$;
