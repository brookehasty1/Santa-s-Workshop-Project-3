<?php
// GET: the next difficulty, the runs behind it, and the current theme.
require_once __DIR__ . '/../includes/adaptive_functions.php';
require_once __DIR__ . '/../includes/reward_functions.php';

api_run(['GET'], function () {
    $userId = require_login();
    $size = query_size(4);
    $result = recommend_difficulty($userId, $size);
    $next = $result['next_difficulty'];
    $result['par'] = par_for($size, $next);
    $result['allowance'] = RUN_ALLOWANCE[$next];
    $result['theme'] = select_theme($userId);
    return $result;
});
