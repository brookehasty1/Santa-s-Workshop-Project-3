<?php
// Backend checks over real HTTP and MySQL. Creates throwaway accounts.
// Usage: php tests/backend_test.php http://localhost:8000
if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }
require_once __DIR__ . '/../includes/game_functions.php';

$base = rtrim(isset($argv[1]) ? $argv[1] : 'http://localhost:8000', '/');
$cookie = '';
$fails = 0;
$passes = 0;

function call($method, $path, $body = null, $type = 'application/json')
{
    global $base, $cookie;
    $headers = "Content-Type: $type\r\n" . ($cookie ? "Cookie: $cookie\r\n" : '');
    $content = is_string($body) ? $body : ($body === null ? '' : json_encode($body));
    $ctx = stream_context_create(['http' => ['method' => $method, 'header' => $headers, 'content' => $content, 'ignore_errors' => true, 'timeout' => 10]]);
    $raw = file_get_contents($base . $path, false, $ctx);
    foreach ($http_response_header as $line) {
        if (preg_match('/^Set-Cookie:\s*([^;]+)/i', $line, $m)) { $cookie = $m[1]; }
    }
    preg_match('/\s(\d{3})/', $http_response_header[0], $m);
    return [(int) $m[1], json_decode($raw, true), $raw];
}

function check($name, $ok, $detail = '')
{
    global $fails, $passes;
    if ($ok) { $passes++; echo "PASS  $name\n"; } else { $fails++; echo "FAIL  $name $detail\n"; }
}

function register()
{
    global $cookie;
    $cookie = '';
    $name = 't_' . bin2hex(random_bytes(5));
    list($code) = call('POST', '/api/auth.php', ['action' => 'register', 'username' => $name, 'password' => 'test-pass-123']);
    check('register a new player', $code === 200);
    return $name;
}

/** Solution from the stored scramble path (test-only: reads the database directly). */
function solution($gameId)
{
    $path = json_decode(query('SELECT p.solution_path FROM puzzles p JOIN game_sessions s ON s.puzzle_id = p.id WHERE s.id = ?', [$gameId])->fetchColumn(), true);
    array_pop($path);
    return array_reverse($path);
}

function start($extra = [])
{
    list($code, $r) = call('POST', '/api/save_game.php', $extra + ['action' => 'start', 'size' => 3, 'mode' => 'candy_cane']);
    if ($code !== 200) { echo "start failed: $code " . json_encode($r) . "\n"; exit(1); }
    return $r['data'];
}

function complete($gameId, $moves)
{
    return call('POST', '/api/save_game.php', ['action' => 'complete', 'game_id' => $gameId, 'moves' => $moves]);
}

// --- board rules (no server needed)
$board = solved_board(4); $blank = 15;
check('legal move: a row slide shifts the chain', !array_diff_assoc(replay_moves($board, [12], 4), array_replace($board, [12 => 0, 13 => 13, 14 => 14, 15 => 15])));
check('illegal move: diagonal tile is rejected', !is_legal_move(10, 15, 4));
$allOk = true;
foreach (BOARD_SIZES as $n) {
    foreach (DIFFICULTIES as $d) {
        list($b, $path) = generate_puzzle($n, $d);
        array_pop($path);
        $allOk = $allOk && $b !== solved_board($n) && replay_moves($b, array_reverse($path), $n) === solved_board($n);
    }
}
check('solvability: every size and difficulty replays back to solved', $allOk);
check('theme boundary: exactly par is aurora, 1 ms over is candy_cane', theme_for_time(64000, 64) === 'aurora' && theme_for_time(64001, 64) === 'candy_cane');
check('theme boundary: 2x par is candy_cane, 1 ms over is fireside', theme_for_time(128000, 64) === 'candy_cane' && theme_for_time(128001, 64) === 'fireside');

// --- auth and validation
list($code) = call('GET', '/api/get_games.php');
check('protected endpoint without login is 401', $code === 401);
$name = register();
list($code) = call('POST', '/api/save_game.php', '{bad json');
check('malformed JSON is 400', $code === 400);
list($code) = call('POST', '/api/save_game.php', ['action' => 'start', 'size' => '3', 'mode' => 'candy_cane']);
check('string "3" is not coerced to size 3 (422)', $code === 422);
list($code) = call('POST', '/api/save_game.php', 'action=start', 'application/x-www-form-urlencoded');
check('form post is refused (415)', $code === 415);
list($code) = call('GET', '/api/save_game.php');
check('wrong method is 405', $code === 405);
list($code) = call('GET', '/api/story.php?chapter=2');
check('locked chapter is 403', $code === 403);
list($code) = call('POST', '/api/story.php', ['action' => 'resume', 'chapter' => 2]);
list(, $st) = call('GET', '/api/story.php');
check('premature access leaves story progress unchanged', $code === 403 && $st['data']['progress']['unlocked'] === 1 && $st['data']['progress']['bookmark'] === 1);

// --- invalid results
$g = start();
list($code) = complete($g['game_id'], []);
check('unsolved board is rejected (422)', $code === 422);
list($code, $r) = complete($g['game_id'], [99]);
check('illegal move is rejected (422)', $code === 422 && $r['error']['code'] === 'illegal_move');

// --- power-ups: effect, allowance, exhaustion
$moves = [];
for ($i = 0; $i < 3; $i++) {
    list($code, $r) = call('POST', '/api/powerups.php', ['game_id' => $g['game_id'], 'type' => 'hint', 'moves' => $moves]);
    check('hint ' . ($i + 1) . ' of 3 is granted', $code === 200);
    if ($i === 0) { check('hint matches the first solution step', $r['data']['effect']['move'] === solution($g['game_id'])[0]); }
}
list($code, $r) = call('POST', '/api/powerups.php', ['game_id' => $g['game_id'], 'type' => 'hint', 'moves' => []]);
check('4th hint on easy is rejected as exhausted (409)', $code === 409 && $r['error']['code'] === 'powerup_exhausted');
$g2 = start(['puzzle_id' => $g['puzzle_id']]);
check('reset replays the same board and restores the allowance', $g2['board'] === $g['board'] && $g2['powerups']['hint']['run_remaining'] === 3);

// --- three completed runs, then an abandoned fourth
register();
$ids = [];
for ($i = 1; $i <= 3; $i++) {
    $g = start();
    check("run $i starts on easy", $g['difficulty'] === 'easy');
    list($code, $r) = complete($g['game_id'], solution($g['game_id']));
    check("run $i completes", $code === 200, json_encode($r));
    $ids[] = $g['game_id'];
    if ($i === 1) {
        check('first completion awards a gift', in_array('first_sleigh', $r['data']['new_gifts'], true));
        check('unassisted completion earns a stored hint', $r['data']['earned_powerup'] === 'hint');
        check('3x3 completion unlocks chapter 2', $r['data']['story']['progress']['unlocked'] === 2);
    }
}
list($code) = complete($ids[0], []);
check('completing the same game twice is 409', $code === 409);
list(, $r) = call('POST', '/api/rewards.php', ['game_id' => $ids[0]]);
$codes = array_column($r['data']['inventory'], 'code');
check('repeat award adds nothing and inventory has no duplicates', $r['data']['new_gifts'] === [] && count($codes) === count(array_unique($codes)));
list(, $r) = call('POST', '/api/story.php', ['action' => 'unlock', 'game_id' => $ids[0]]);
check('an old 3x3 run cannot unlock another chapter', $r['data']['unlocked_now'] === false && $r['data']['progress']['unlocked'] === 2);

list(, $before) = call('GET', '/api/get_difficulty.php?size=3');
check('rule predicts medium after three fast unassisted runs', $before['data']['next_difficulty'] === 'medium' && $before['data']['score'] === 3);
$fourth = start();
check('fourth puzzle is generated at medium', $fourth['difficulty'] === 'medium');
call('POST', '/api/save_game.php', ['action' => 'abandon', 'game_id' => $fourth['game_id']]);
list(, $after) = call('GET', '/api/get_difficulty.php?size=3');
check('abandoned run adds no adaptation input', $after['data']['inputs'] === $before['data']['inputs'] && $after['data']['next_difficulty'] === 'medium');
list($code) = complete($fourth['game_id'], solution($fourth['game_id']));
check('abandoned run cannot be completed later (409)', $code === 409);

list(, $r) = call('GET', '/api/get_player_stats.php');
check('stats count 3 completed, 1 abandoned', $r['data']['totals']['completed'] === 3 && $r['data']['totals']['abandoned'] === 1);
list(, $r) = call('GET', '/api/get_games.php');
check('history returns all 4 runs', $r['data']['total'] === 4);
list($code, , $html) = call('GET', '/leaderboard.php?size=3&difficulty=easy');
check('leaderboard page renders ranked rows', $code === 200 && strpos($html, '<td>1</td>') !== false);

// --- one player cannot touch another's game
$mine = start();
register();
list($code) = call('POST', '/api/save_game.php', ['action' => 'abandon', 'game_id' => $mine['game_id']]);
check("another player's game is 404", $code === 404);

echo "\n$passes passed, $fails failed\n";
exit($fails ? 1 : 0);
