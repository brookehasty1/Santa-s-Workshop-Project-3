<?php
// GET: balances.  POST {game_id, type, moves} : use a hint or preview.
require_once __DIR__ . '/../includes/game_functions.php';

api_run(['GET', 'POST'], function ($method) {
    $userId = require_login();
    if ($method === 'POST') {
        return use_powerup($userId, read_json());
    }
    $gameId = query_int('game_id', null, 1, 2147483647);
    if ($gameId === null) {
        return ['stored' => get_balances($userId)];
    }
    return ['powerups' => powerup_status($userId, $gameId)];
});
