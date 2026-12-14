<?php
// GET: inventory.  POST {game_id} : award gifts for a completed game (no duplicates).
require_once __DIR__ . '/../includes/game_functions.php';

api_run(['GET', 'POST'], function ($method) {
    $userId = require_login();
    $new = [];
    if ($method === 'POST') {
        $gameId = need_int(read_json(), 'game_id');
        $new = transaction(function () use ($userId, $gameId) {
            lock_user($userId);
            return award_gifts($userId, find_session($userId, $gameId));
        });
    }
    return [
        'new_gifts' => $new,
        'inventory' => get_inventory($userId),
        // every gift, so the front end can show locked ones too
        'catalog'   => query('SELECT code, name, description FROM gifts ORDER BY id')->fetchAll(),
    ];
});
