<?php
// GET: the logged-in player's history, newest first.
require_once __DIR__ . '/../includes/functions.php';

api_run(['GET'], function () {
    $userId = require_login();
    $page = query_int('page', 1, 1, 100000);
    $per = query_int('per_page', 20, 1, 100);
    $total = (int) query('SELECT COUNT(*) FROM game_sessions WHERE user_id = ?', [$userId])->fetchColumn();
    $games = query(
        'SELECT s.id AS game_id, s.puzzle_id, p.board_size AS size, p.difficulty, s.difficulty_source, s.mode, s.theme,
                s.status, s.move_count, s.duration_ms, s.hints_used, s.previews_used, s.started_at, s.finished_at
           FROM game_sessions s JOIN puzzles p ON p.id = s.puzzle_id
          WHERE s.user_id = ? ORDER BY s.id DESC
          LIMIT ' . $per . ' OFFSET ' . (($page - 1) * $per),
        [$userId]
    )->fetchAll();
    return ['page' => $page, 'per_page' => $per, 'total' => $total, 'games' => $games];
});
