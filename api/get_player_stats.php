<?php
// GET: statistics computed from stored runs. Times are milliseconds.
require_once __DIR__ . '/../includes/functions.php';

api_run(['GET'], function () {
    $userId = require_login();
    $totals = ['active' => 0, 'completed' => 0, 'abandoned' => 0];
    foreach (query('SELECT status, COUNT(*) AS n FROM game_sessions WHERE user_id = ? GROUP BY status', [$userId]) as $r) {
        $totals[$r['status']] = (int) $r['n'];
    }
    // Board size, difficulty and assistance are kept apart so averages are comparable.
    $groups = query(
        "SELECT p.board_size AS size, p.difficulty, (s.hints_used + s.previews_used > 0) AS assisted,
                COUNT(*) AS sample_size,
                ROUND(AVG(s.duration_ms)) AS avg_duration_ms, MIN(s.duration_ms) AS best_duration_ms,
                ROUND(AVG(s.move_count), 1) AS avg_moves, MIN(s.move_count) AS best_moves
           FROM game_sessions s JOIN puzzles p ON p.id = s.puzzle_id
          WHERE s.user_id = ? AND s.status = 'completed'
          GROUP BY p.board_size, p.difficulty, assisted
          ORDER BY p.board_size, p.difficulty, assisted",
        [$userId]
    )->fetchAll();
    $progression = query(
        "SELECT s.id AS game_id, p.board_size AS size, p.difficulty, s.duration_ms, s.move_count, s.finished_at
           FROM game_sessions s JOIN puzzles p ON p.id = s.puzzle_id
          WHERE s.user_id = ? AND s.status = 'completed'
          ORDER BY s.finished_at DESC, s.id DESC LIMIT 20",
        [$userId]
    )->fetchAll();
    return ['totals' => $totals, 'groups' => $groups, 'progression' => array_reverse($progression)];
});
