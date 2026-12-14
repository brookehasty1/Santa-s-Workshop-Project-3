<?php
// GET: read.  POST {action: unlock, game_id} or {action: resume, chapter}.
require_once __DIR__ . '/../includes/game_functions.php';

api_run(['GET', 'POST'], function ($method) {
    $userId = require_login();
    if ($method === 'GET') {
        $chapter = query_int('chapter', null, 1, 255);
        return $chapter === null ? story_overview($userId) : story_chapter($userId, $chapter);
    }
    $in = read_json();
    if (need_choice($in, 'action', ['unlock', 'resume']) === 'resume') {
        return ['progress' => story_set_bookmark($userId, need_int($in, 'chapter', 1, 255))];
    }
    $gameId = need_int($in, 'game_id');
    return transaction(function () use ($userId, $gameId) {
        lock_user($userId);
        return story_try_unlock($userId, find_session($userId, $gameId));
    });
});
