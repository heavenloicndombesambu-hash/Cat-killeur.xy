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
  target_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  action TEXT NOT NULL CHECK (action IN ('ban','unban','grant_cataris','gift_item')),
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
  winner TEXT CHECK (winner IN ('good','evil') OR winner IS NULL),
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
