# Santa's Workshop

A sliding tile puzzle with adaptive difficulty, row/column slide shuffling, gifts, holiday power-ups and a Christmas story mode. Built with HTML, CSS, JavaScript, PHP and MySQL.

**Live site:** [https://codd.cs.gsu.edu/~bhasty1/SantasWorkshop/](https://codd.cs.gsu.edu/~bhasty1/santasWorkshopFinal/game.php)

## Credits
- **JavaScript and CSS:** Hamza Yasin
- **Backend and database:** Brooke Hasty

## Features
- Board sizes 3x3, 4x4 (default), 6x6, 8x8 and 10x10
- Row and column slides, with solvable shuffles
- Difficulty that adapts to completed games
- Hints and previews, limited by difficulty
- Gift inventory, story chapters and performance-based themes
- Accounts, game history, player statistics and leaderboard

## Project structure
```
index.php               Home page
game.php                Game page
leaderboard.php         Ranked results
demo.html               Backend test page (not part of the game)

assets/css/             style.css, game.css, themes.css, animations.css
assets/js/              game.js, puzzle.js, gameState.js, adaptive.js, timer.js,
                        audio.js, themes.js, powerups.js, analytics.js
assets/images/          Puzzle and theme images
assets/audio/           Music and sound effects

api/auth.php            Register, log in, log out, preferences
api/save_game.php       Start, complete and abandon games
api/get_games.php       Game history
api/get_player_stats.php Player statistics
api/get_difficulty.php  Next difficulty
api/rewards.php         Gift inventory
api/powerups.php        Hints and previews
api/story.php           Story chapters

includes/db_connect.php          MySQL connection
includes/functions.php           Shared utilities and board rules
includes/game_functions.php      Game lifecycle and validation
includes/adaptive_functions.php  Difficulty and theme rules
includes/reward_functions.php    Gifts and power-ups
includes/story_functions.php     Story progress
includes/config.local.example.php  Template for database settings

database/schema.sql     Tables and starting data
tests/backend_test.php  Backend tests
BACKEND.md              API contract and game rules
.htaccess, .gitignore   Folder protection and ignored files
```

## Setup on Codd
Requires PHP 7.3 or newer and MySQL.

1. Upload the project to `~/public_html/`.
2. From the project folder:
   ```bash
   cp includes/config.local.example.php includes/config.local.php
   nano includes/config.local.php      # your database name, username, password
   mysql -u USERNAME -p DBNAME < database/schema.sql
   ```
3. Open `https://codd.cs.gsu.edu/~USERNAME/SantasWorkshop/`.

Never commit `includes/config.local.php`.

## Adaptive difficulty
Each board size uses its last three completed games. A game scores +1 (within par moves and time, no help), -1 (more than double par moves or time) or 0. A total of +2 or more raises the difficulty; -2 or less lowers it. Abandoned games are ignored. Full rules are in `BACKEND.md`.

## Testing
On a development database:
```bash
php -S 127.0.0.1:8000
php tests/backend_test.php http://127.0.0.1:8000
```
The backend passed 43 of 43 checks on PHP 8.3 and MariaDB 10.11, before it was combined with the front end. These tests do not cover the JavaScript or CSS.

## Known limitations
- The server verifies that moves solve the puzzle, not that a person made them.
- Replayed boards still count toward difficulty, gifts and story progress.
- There is no login rate limiting.
- Hints follow the shuffle path back and may not be the shortest solution.
