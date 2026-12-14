<?php
// POST {action: start | complete | abandon}
require_once __DIR__ . '/../includes/game_functions.php';

api_run(['POST'], function () {
    $userId = require_login();
    $in = read_json();
    $action = need_choice($in, 'action', ['start', 'complete', 'abandon']);
    if ($action === 'start') {
        return start_game($userId, $in);
    }
    return $action === 'complete' ? complete_game($userId, $in) : abandon_game($userId, $in);
});
