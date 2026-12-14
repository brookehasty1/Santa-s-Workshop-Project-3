<?php
// The adaptation rule. It reads ONLY runs with status = 'completed'.

require_once __DIR__ . '/functions.php';

const ADAPT_WINDOW = 3;

/** Newest first. Pass a size to keep incomparable boards apart. */
function completed_runs($userId, $size = null, $limit = ADAPT_WINDOW)
{
    $sql = "SELECT s.id, p.board_size, p.difficulty, s.move_count, s.duration_ms,
                   s.hints_used + s.previews_used AS assists, s.finished_at
              FROM game_sessions s JOIN puzzles p ON p.id = s.puzzle_id
             WHERE s.user_id = ? AND s.status = 'completed'";
    $params = [$userId];
    if ($size !== null) {
        $sql .= ' AND p.board_size = ?';
        $params[] = $size;
    }
    $sql .= ' ORDER BY s.finished_at DESC, s.id DESC LIMIT ' . (int) $limit;
    return query($sql, $params)->fetchAll();
}

/**
 * +1: within par moves AND par time, with no assistance.
 * -1: more than double par moves OR double par time.
 *  0: anything else.
 */
function rate_run(array $run)
{
    $par = par_for((int) $run['board_size'], $run['difficulty']);
    $moves = (int) $run['move_count'];
    $ms = (int) $run['duration_ms'];
    if ($moves > 2 * $par['moves'] || $ms > 2000 * $par['seconds']) {
        return -1;
    }
    if ($moves <= $par['moves'] && $ms <= 1000 * $par['seconds'] && (int) $run['assists'] === 0) {
        return 1;
    }
    return 0;
}

/**
 * No history: easy. Fewer than 3 completed runs: keep the latest difficulty.
 * Otherwise sum the last 3 ratings: >= +2 moves up one level from the latest
 * run, <= -2 moves down one level, anything else stays.
 */
function recommend_difficulty($userId, $size)
{
    $runs = completed_runs($userId, $size);
    $current = $runs ? $runs[0]['difficulty'] : 'easy';
    $inputs = [];
    $total = 0;
    foreach ($runs as $run) {
        $rating = rate_run($run);
        $total += $rating;
        $inputs[] = [
            'game_id' => (int) $run['id'],
            'difficulty' => $run['difficulty'],
            'move_count' => (int) $run['move_count'],
            'duration_ms' => (int) $run['duration_ms'],
            'assisted' => (int) $run['assists'] > 0,
            'rating' => $rating,
        ];
    }
    $level = array_search($current, DIFFICULTIES, true);
    if (count($runs) === ADAPT_WINDOW) {
        if ($total >= 2) {
            $level = min($level + 1, count(DIFFICULTIES) - 1);
        } elseif ($total <= -2) {
            $level = max($level - 1, 0);
        }
    }
    return [
        'size' => (int) $size,
        'current_difficulty' => $current,
        'next_difficulty' => DIFFICULTIES[$level],
        'score' => $total,
        'inputs' => $inputs,
    ];
}

/**
 * Festive theme rule, from the latest completed run's time against par:
 * <= par: aurora, <= 2x par: candy_cane, slower: fireside, no runs: workshop.
 */
function theme_for_time($durationMs, $parSeconds)
{
    if ($durationMs <= 1000 * $parSeconds) {
        return 'aurora';
    }
    return $durationMs <= 2000 * $parSeconds ? 'candy_cane' : 'fireside';
}

function select_theme($userId)
{
    $runs = completed_runs($userId, null, 1);
    if (!$runs) {
        return ['theme' => 'workshop', 'based_on' => null];
    }
    $run = $runs[0];
    $par = par_for((int) $run['board_size'], $run['difficulty']);
    return [
        'theme' => theme_for_time((int) $run['duration_ms'], $par['seconds']),
        'based_on' => ['game_id' => (int) $run['id'], 'duration_ms' => (int) $run['duration_ms'], 'par_seconds' => $par['seconds']],
    ];
}
