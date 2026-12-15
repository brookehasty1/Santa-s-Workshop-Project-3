-- Santa's Workshop: tables, relationships and seed rows.
-- Run mysql -u bhasty1 -p bhasty1 < database/schema.sql

CREATE TABLE IF NOT EXISTS users (
  id            INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  username      VARCHAR(24)  NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  created_at    DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_users_username (username)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS user_preferences (
  user_id        INT UNSIGNED NOT NULL PRIMARY KEY,
  color_scheme   ENUM('day','night') NOT NULL DEFAULT 'day',
  sound_enabled  TINYINT(1) NOT NULL DEFAULT 0,
  preferred_size TINYINT UNSIGNED NOT NULL DEFAULT 4,
  preferred_mode VARCHAR(20) NOT NULL DEFAULT 'candy_cane',
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- A generated puzzle: starting board plus the path that produced it (the solution in reverse).
CREATE TABLE IF NOT EXISTS puzzles (
  id            INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  board_size    TINYINT UNSIGNED NOT NULL,
  difficulty    ENUM('easy','medium','hard') NOT NULL,
  initial_board TEXT NOT NULL,
  solution_path TEXT NOT NULL,
  created_at    DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  CHECK (board_size IN (3,4,6,8,10))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS game_sessions (
  id                INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  user_id           INT UNSIGNED NOT NULL,
  puzzle_id         INT UNSIGNED NOT NULL,
  mode              VARCHAR(20) NOT NULL,
  theme             VARCHAR(20) NOT NULL,
  difficulty_source ENUM('adaptive','manual','replay') NOT NULL,
  status            ENUM('active','completed','abandoned') NOT NULL DEFAULT 'active',
  move_count        INT UNSIGNED NULL,
  move_log          MEDIUMTEXT NULL,
  duration_ms       INT UNSIGNED NULL,
  hints_used        TINYINT UNSIGNED NOT NULL DEFAULT 0,
  previews_used     TINYINT UNSIGNED NOT NULL DEFAULT 0,
  started_at        DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  finished_at       DATETIME(3) NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (puzzle_id) REFERENCES puzzles(id),
  KEY idx_sessions_user (user_id, status, finished_at),
  KEY idx_sessions_leaderboard (status, puzzle_id, duration_ms, move_count),
  CHECK (status <> 'completed' OR (move_count IS NOT NULL AND duration_ms IS NOT NULL AND finished_at IS NOT NULL))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Analytics event trail.
CREATE TABLE IF NOT EXISTS game_events (
  id         INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  session_id INT UNSIGNED NOT NULL,
  event_type ENUM('start','complete','abandon','hint','preview') NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  FOREIGN KEY (session_id) REFERENCES game_sessions(id) ON DELETE CASCADE,
  KEY idx_events_session (session_id, event_type)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS gifts (
  id          TINYINT UNSIGNED NOT NULL PRIMARY KEY,
  code        VARCHAR(30) NOT NULL UNIQUE,
  name        VARCHAR(60) NOT NULL,
  description VARCHAR(150) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS player_gifts (
  user_id    INT UNSIGNED NOT NULL,
  gift_id    TINYINT UNSIGNED NOT NULL,
  session_id INT UNSIGNED NOT NULL,
  awarded_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (user_id, gift_id),            -- one copy of each gift per player
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (gift_id) REFERENCES gifts(id),
  FOREIGN KEY (session_id) REFERENCES game_sessions(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Earned charges that carry over between runs.
CREATE TABLE IF NOT EXISTS powerup_balances (
  user_id INT UNSIGNED NOT NULL,
  powerup ENUM('hint','preview') NOT NULL,
  balance TINYINT UNSIGNED NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, powerup),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS story_chapters (
  chapter_no    TINYINT UNSIGNED NOT NULL PRIMARY KEY,
  title         VARCHAR(80) NOT NULL,
  body          TEXT NOT NULL,
  required_size TINYINT UNSIGNED NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS story_progress (
  user_id  INT UNSIGNED NOT NULL PRIMARY KEY,
  unlocked TINYINT UNSIGNED NOT NULL DEFAULT 1,   -- highest chapter available
  bookmark TINYINT UNSIGNED NOT NULL DEFAULT 1,   -- where to resume reading
  finished TINYINT(1) NOT NULL DEFAULT 0,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS story_unlocks (
  user_id     INT UNSIGNED NOT NULL,
  chapter_no  TINYINT UNSIGNED NOT NULL,           -- chapter that was completed
  session_id  INT UNSIGNED NOT NULL,
  unlocked_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (user_id, chapter_no),
  UNIQUE KEY uq_unlock_session (session_id),       -- one run advances at most one chapter
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (chapter_no) REFERENCES story_chapters(chapter_no),
  FOREIGN KEY (session_id) REFERENCES game_sessions(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

INSERT IGNORE INTO gifts (id, code, name, description) VALUES
 (1,'first_sleigh','Wooden Sleigh','Complete your first puzzle.'),
 (2,'no_magic','Honest Elf Hat','Complete a puzzle with no hints or previews.'),
 (3,'swift_elf','Silver Stopwatch','Finish within par time.'),
 (4,'sharp_mover','Candy Cane Compass','Finish within par moves.'),
 (5,'big_builder','Giant Toy Chest','Complete a 6x6 or larger puzzle.'),
 (6,'three_runs','Golden Bell','Complete three puzzles.');

INSERT IGNORE INTO story_chapters (chapter_no, title, body, required_size) VALUES
 (1,'The Scrambled Blueprint','A gust through the workshop door has scattered Santa''s smallest toy blueprint. Put the pieces back before the elves start building.',3),
 (2,'The Stable Map','The blueprint is whole, but the reindeer map is in pieces. Comet refuses to fly without it.',4),
 (3,'The Frozen List','Frost has jumbled the Nice List. Restore it before the ink freezes for good.',4),
 (4,'The Great Sleigh','The sleigh plans are bigger than any elf has tackled. The whole workshop is watching you.',6),
 (5,'Christmas Eve','One last chart of the night sky stands between Santa and take-off.',8);
