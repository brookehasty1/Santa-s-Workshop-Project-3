<?php
// Start, complete and abandon runs. Completion is the only place progress changes.

require_once __DIR__ . '/functions.php';
require_once __DIR__ . '/adaptive_functions.php';
require_once __DIR__ . '/reward_functions.php';
require_once __DIR__ . '/story_functions.php';

/**
 * Scramble the solved board with alternating row and column slides.
 * Only legal slides are used, so every board is solvable.
 * Returns [board, path], where path lists each blank position, starting solved.
 */
function generate_puzzle($size, $difficulty)
{
    do {
        $board = solved_board($size);
        $blank = $size * $size - 1;
        $path = [$blank];
        $horizontal = random_int(0, 1) === 1;
        for ($i = 0, $n = shuffle_depth($size, $difficulty); $i < $n; $i++) {
            $row = intdiv($blank, $size);
            $col = $blank % $size;
            $k = random_int(0, $size - 2);          // any other index on this line
            if ($horizontal) {
                $pos = $row * $size + ($k >= $col ? $k + 1 : $k);
            } else {
                $pos = ($k >= $row ? $k + 1 : $k) * $size + $col;
            }
            apply_move($board, $blank, $pos, $size);
            $path[] = $pos;
            $horizontal = !$horizontal;
        }
    } while ($board === solved_board($size));
    return [$board, $path];
}

/** Fetch one of the player's own games with its puzzle. */
function find_session($userId, $gameId, $forUpdate = false)
{
    $row = query(
        'SELECT s.*, p.board_size, p.difficulty, p.initial_board, p.solution_path
           FROM game_sessions s JOIN puzzles p ON p.id = s.puzzle_id
          WHERE s.id = ? AND s.user_id = ?' . ($forUpdate ? ' FOR UPDATE' : ''),
        [$gameId, $userId]
    )->fetch();
    if (!$row) {
        throw new ApiError(404, 'not_found', 'Game not found.');
    }
    return $row;
}

function require_active(array $session)
{
    if ($session['status'] !== 'active') {
        throw new ApiError(409, 'not_active', 'This game is already ' . $session['status'] . '.');
    }
}

function abandon_active_games($userId)
{
    $ids = query("SELECT id FROM game_sessions WHERE user_id = ? AND status = 'active'", [$userId])
        ->fetchAll(PDO::FETCH_COLUMN);
    foreach ($ids as $id) {
        query("UPDATE game_sessions SET status = 'abandoned', finished_at = NOW(3) WHERE id = ?", [$id]);
        log_event($id, 'abandon');
    }
}

/**
 * Start: With puzzle_id the same board is replayed.
 * Or a new board is generated; difficulty defaults to the adaptive rule.
 */
function start_game($userId, array $in)
{
    $mode = need_choice($in, 'mode', MODES);
    return transaction(function () use ($userId, $in, $mode) {
        lock_user($userId);
        if (isset($in['puzzle_id'])) {
            // Only boards this player has already been given.
            $puzzle = query(
                'SELECT p.* FROM puzzles p JOIN game_sessions s ON s.puzzle_id = p.id
                  WHERE p.id = ? AND s.user_id = ? LIMIT 1',
                [need_int($in, 'puzzle_id'), $userId]
            )->fetch();
            if (!$puzzle) {
                throw new ApiError(404, 'not_found', 'Puzzle not found.');
            }
            $puzzleId = (int) $puzzle['id'];
            $size = (int) $puzzle['board_size'];
            $difficulty = $puzzle['difficulty'];
            $board = json_decode($puzzle['initial_board'], true);
            $source = 'replay';
        } else {
            $size = need_choice($in, 'size', BOARD_SIZES);
            if (isset($in['difficulty']) && $in['difficulty'] !== 'auto') {
                $difficulty = need_choice($in, 'difficulty', DIFFICULTIES);
                $source = 'manual';
            } else {
                $difficulty = recommend_difficulty($userId, $size)['next_difficulty'];
                $source = 'adaptive';
            }
            list($board, $path) = generate_puzzle($size, $difficulty);
            query('INSERT INTO puzzles (board_size, difficulty, initial_board, solution_path) VALUES (?, ?, ?, ?)',
                [$size, $difficulty, json_encode($board), json_encode($path)]);
            $puzzleId = (int) db()->lastInsertId();
        }

        abandon_active_games($userId);
        $theme = select_theme($userId)['theme'];
        query('INSERT INTO game_sessions (user_id, puzzle_id, mode, theme, difficulty_source) VALUES (?, ?, ?, ?, ?)',
            [$userId, $puzzleId, $mode, $theme, $source]);
        $gameId = (int) db()->lastInsertId();
        log_event($gameId, 'start');

        return [
            'game_id' => $gameId,
            'puzzle_id' => $puzzleId,
            'size' => $size,
            'difficulty' => $difficulty,
            'difficulty_source' => $source,
            'mode' => $mode,
            'theme' => $theme,
            'board' => $board,
            'par' => par_for($size, $difficulty),
            'powerups' => powerup_status($userId, $gameId),
        ];
    });
}

/**
 * When completed: The server replays the moves, confirms the board is
 * solved, then records the result, gifts, charges and story in one transaction.
 */
function complete_game($userId, array $in)
{
    $gameId = need_int($in, 'game_id');
    return transaction(function () use ($userId, $gameId, $in) {
        lock_user($userId);
        $s = find_session($userId, $gameId, true);
        require_active($s);
        $size = (int) $s['board_size'];
        $moves = isset($in['moves']) ? $in['moves'] : null;
        $board = replay_moves(json_decode($s['initial_board'], true), $moves, $size);
        if ($board !== solved_board($size)) {
            throw new ApiError(422, 'not_solved', 'Those moves do not solve the puzzle.');
        }

        // Time is measured by the database clock.
        query("UPDATE game_sessions
                  SET status = 'completed', move_count = ?, move_log = ?, finished_at = NOW(3),
                      duration_ms = TIMESTAMPDIFF(MICROSECOND, started_at, NOW(3)) DIV 1000
                WHERE id = ?", [count($moves), json_encode($moves), $gameId]);
        log_event($gameId, 'complete');

        $done = find_session($userId, $gameId);
        return [
            'game_id' => $gameId,
            'move_count' => (int) $done['move_count'],
            'duration_ms' => (int) $done['duration_ms'],
            'assisted' => $done['hints_used'] + $done['previews_used'] > 0,
            'new_gifts' => award_gifts($userId, $done),
            'earned_powerup' => grant_earned_powerup($userId, $done),
            'story' => story_try_unlock($userId, $done),
            'next' => recommend_difficulty($userId, $size),
            'theme' => select_theme($userId),
        ];
    });
}

function abandon_game($userId, array $in)
{
    $gameId = need_int($in, 'game_id');
    return transaction(function () use ($userId, $gameId) {
        lock_user($userId);
        require_active(find_session($userId, $gameId, true));
        query("UPDATE game_sessions SET status = 'abandoned', finished_at = NOW(3) WHERE id = ?", [$gameId]);
        log_event($gameId, 'abandon');
        return ['game_id' => $gameId, 'status' => 'abandoned'];
    });
}
