<?php
// Gifts and power-up balances.

require_once __DIR__ . '/functions.php';

const RUN_ALLOWANCE = [
    'easy'   => ['hint' => 3, 'preview' => 3],
    'medium' => ['hint' => 2, 'preview' => 2],
    'hard'   => ['hint' => 1, 'preview' => 1],
];
const MAX_BALANCE = 5;

/** Award based on game actions. */
function award_gifts($userId, array $run)
{
    if ($run['status'] !== 'completed') {
        throw new ApiError(409, 'not_completed', 'Only completed games earn gifts.');
    }
    $par = par_for((int) $run['board_size'], $run['difficulty']);
    $count = (int) query("SELECT COUNT(*) FROM game_sessions WHERE user_id = ? AND status = 'completed'", [$userId])
        ->fetchColumn();
    $earned = [
        'first_sleigh' => true,
        'no_magic'     => $run['hints_used'] + $run['previews_used'] === 0,
        'swift_elf'    => (int) $run['duration_ms'] <= 1000 * $par['seconds'],
        'sharp_mover'  => (int) $run['move_count'] <= $par['moves'],
        'big_builder'  => (int) $run['board_size'] >= 6,
        'three_runs'   => $count >= 3,
    ];
    $new = [];
    foreach (array_keys(array_filter($earned)) as $code) {
        // The primary key (user_id, gift_id) prevents duplicates.
        $stmt = query('INSERT IGNORE INTO player_gifts (user_id, gift_id, session_id)
                       SELECT ?, id, ? FROM gifts WHERE code = ?', [$userId, $run['id'], $code]);
        if ($stmt->rowCount() === 1) {
            $new[] = $code;
        }
    }
    return $new;
}

function get_inventory($userId)
{
    return query('SELECT g.code, g.name, g.description, pg.session_id AS game_id, pg.awarded_at
                    FROM player_gifts pg JOIN gifts g ON g.id = pg.gift_id
                   WHERE pg.user_id = ? ORDER BY pg.awarded_at, g.id', [$userId])->fetchAll();
}

function get_balances($userId)
{
    $balances = ['hint' => 0, 'preview' => 0];
    foreach (query('SELECT powerup, balance FROM powerup_balances WHERE user_id = ?', [$userId]) as $row) {
        $balances[$row['powerup']] = (int) $row['balance'];
    }
    return $balances;
}

/**
 * An unassisted completion earns one stored charge, alternating hint/preview,
 * but only on a puzzle's first completion.
 */
function grant_earned_powerup($userId, array $run)
{
    if ($run['hints_used'] + $run['previews_used'] > 0) {
        return null;
    }
    $solves = (int) query("SELECT COUNT(*) FROM game_sessions WHERE user_id = ? AND puzzle_id = ? AND status = 'completed'",
        [$userId, $run['puzzle_id']])->fetchColumn();
    if ($solves > 1) {
        return null;
    }
    $balances = get_balances($userId);
    $type = $balances['hint'] <= $balances['preview'] ? 'hint' : 'preview';
    if ($balances[$type] >= MAX_BALANCE) {
        return null;
    }
    query('INSERT INTO powerup_balances (user_id, powerup, balance) VALUES (?, ?, 1)
           ON DUPLICATE KEY UPDATE balance = balance + 1', [$userId, $type]);
    return $type;
}

/** Remaining assistance for a run: per-run allowance (resets each run) plus stored charges. */
function powerup_status($userId, $gameId)
{
    $s = find_session($userId, $gameId);
    $allow = RUN_ALLOWANCE[$s['difficulty']];
    $used = ['hint' => (int) $s['hints_used'], 'preview' => (int) $s['previews_used']];
    $balances = get_balances($userId);
    $out = [];
    foreach ($allow as $type => $limit) {
        $out[$type] = [
            'run_allowance' => $limit,
            'used_this_run' => $used[$type],
            'run_remaining' => max(0, $limit - $used[$type]),
            'stored' => $balances[$type],
        ];
    }
    return $out;
}

/**
 * The next step back to solved. $path is the scramble's blank positions followed
 * by the player's moves. Consecutive slides along one line are merged, so
 * detours cancel out, and the previous blank position is the tile to click.
 */
function hint_move(array $path, $size)
{
    $stack = [];
    foreach ($path as $pos) {
        $n = count($stack);
        if ($n >= 2) {
            $a = $stack[$n - 2];
            $b = $stack[$n - 1];
            $sameRow = intdiv($a, $size) === intdiv($b, $size) && intdiv($b, $size) === intdiv($pos, $size);
            $sameCol = $a % $size === $b % $size && $b % $size === $pos % $size;
            if ($sameRow || $sameCol) {
                array_pop($stack);
            }
        }
        if (end($stack) !== $pos) {
            $stack[] = $pos;
        }
    }
    return count($stack) > 1 ? $stack[count($stack) - 2] : null;
}

/** Spend one hint or preview. */
function use_powerup($userId, array $in)
{
    $gameId = need_int($in, 'game_id');
    $type = need_choice($in, 'type', ['hint', 'preview']);
    return transaction(function () use ($userId, $gameId, $type, $in) {
        lock_user($userId);
        $s = find_session($userId, $gameId, true);
        require_active($s);
        $size = (int) $s['board_size'];

        $effect = ['display_seconds' => $type === 'hint' ? 4 : 5];
        if ($type === 'hint') {
            $moves = isset($in['moves']) ? $in['moves'] : null;
            replay_moves(json_decode($s['initial_board'], true), $moves, $size);
            $next = hint_move(array_merge(json_decode($s['solution_path'], true), $moves), $size);
            if ($next === null) {
                throw new ApiError(409, 'already_solved', 'The board is already solved.');
            }
            $effect['move'] = $next;
        } else {
            $effect['solved_board'] = solved_board($size);
        }

        $column = $type === 'hint' ? 'hints_used' : 'previews_used';
        if ((int) $s[$column] >= RUN_ALLOWANCE[$s['difficulty']][$type]) {
            $spent = query('UPDATE powerup_balances SET balance = balance - 1
                             WHERE user_id = ? AND powerup = ? AND balance > 0', [$userId, $type]);
            if ($spent->rowCount() !== 1) {
                throw new ApiError(409, 'powerup_exhausted', "No {$type}s left for this run.");
            }
        }
        query("UPDATE game_sessions SET $column = $column + 1 WHERE id = ?", [$gameId]);
        log_event($gameId, $type);
        return ['type' => $type, 'effect' => $effect, 'powerups' => powerup_status($userId, $gameId)];
    });
}
