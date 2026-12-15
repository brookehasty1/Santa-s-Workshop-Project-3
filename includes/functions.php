<?php
// Shared utilities: JSON responses, request validation, login, board rules.

require_once __DIR__ . '/db_connect.php';

const BOARD_SIZES  = [3, 4, 6, 8, 10];
const DIFFICULTIES = ['easy', 'medium', 'hard'];
const MODES        = ['candy_cane', 'midnight', 'fireside', 'golden'];
const MAX_MOVES    = 20000;

class ApiError extends Exception
{
    public $status;
    public $errorCode;

    public function __construct($status, $errorCode, $message)
    {
        parent::__construct($message);
        $this->status = $status;
        $this->errorCode = $errorCode;
    }
}

function json_response($status, $payload)
{
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    header('X-Content-Type-Options: nosniff');
    echo json_encode($payload);
    exit;
}

function start_session()
{
    if (session_status() !== PHP_SESSION_ACTIVE) {
        session_set_cookie_params([
            'httponly' => true,
            'samesite' => 'Lax',
            'secure'   => !empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off',
            'path'     => '/',
        ]);
        session_start();
    }
}

/**
 * Entry point for every endpoint. Runs $handler($method) and turns the result,
 * or any failure, into the one JSON shape the front end relies on.
 */
function api_run(array $methods, callable $handler)
{
    ini_set('display_errors', '0');
    try {
        $method = isset($_SERVER['REQUEST_METHOD']) ? $_SERVER['REQUEST_METHOD'] : 'GET';
        if (!in_array($method, $methods, true)) {
            header('Allow: ' . implode(', ', $methods));
            throw new ApiError(405, 'method_not_allowed', 'Method not allowed.');
        }
        start_session();
        json_response(200, ['ok' => true, 'data' => $handler($method)]);
    } catch (ApiError $e) {
        json_response($e->status, ['ok' => false, 'error' => ['code' => $e->errorCode, 'message' => $e->getMessage()]]);
    } catch (PDOException $e) {
        error_log('DB error: ' . $e->getMessage());
        json_response(503, ['ok' => false, 'fallback' => 'visit_only', 'error' => [
            'code' => 'db_unavailable',
            'message' => 'The database is unavailable. Nothing was saved.',
        ]]);
    } catch (Throwable $e) {
        error_log('Server error: ' . $e->getMessage());
        json_response(500, ['ok' => false, 'error' => ['code' => 'server_error', 'message' => 'Unexpected server error.']]);
    }
}

/** Decode a JSON object body. Requiring this content type also blocks cross-site form posts. */
function read_json()
{
    $type = isset($_SERVER['CONTENT_TYPE']) ? $_SERVER['CONTENT_TYPE'] : '';
    if (stripos($type, 'application/json') !== 0) {
        throw new ApiError(415, 'bad_content_type', 'Send Content-Type: application/json.');
    }
    $raw = file_get_contents('php://input', false, null, 0, 200001);
    if (strlen($raw) > 200000) {
        throw new ApiError(413, 'too_large', 'Request body is too large.');
    }
    $data = json_decode($raw);
    if (!($data instanceof stdClass)) {
        throw new ApiError(400, 'bad_json', 'Body must be a JSON object.');
    }
    return (array) $data;
}

// Validators never coerce: "4" is not 4.
function need_int(array $in, $key, $min = 1, $max = 2147483647)
{
    if (!isset($in[$key]) || !is_int($in[$key]) || $in[$key] < $min || $in[$key] > $max) {
        throw new ApiError(422, 'invalid_field', "Field '$key' must be an integer from $min to $max.");
    }
    return $in[$key];
}

function need_choice(array $in, $key, array $allowed)
{
    if (!isset($in[$key]) || !in_array($in[$key], $allowed, true)) {
        throw new ApiError(422, 'invalid_field', "Field '$key' must be one of: " . implode(', ', $allowed) . '.');
    }
    return $in[$key];
}

/** Query-string integer (GET values are strings, so check the digits). */
function query_int($key, $default, $min, $max)
{
    if (!isset($_GET[$key]) || $_GET[$key] === '') {
        return $default;
    }
    $v = $_GET[$key];
    if (!is_string($v) || !ctype_digit($v) || (int) $v < $min || (int) $v > $max) {
        throw new ApiError(422, 'invalid_field', "Query '$key' must be an integer from $min to $max.");
    }
    return (int) $v;
}

function query_size($default)
{
    $size = query_int('size', $default, 3, 10);
    if ($size !== null && !in_array($size, BOARD_SIZES, true)) {
        throw new ApiError(422, 'invalid_field', 'Unsupported board size.');
    }
    return $size;
}

function require_login()
{
    if (empty($_SESSION['user_id'])) {
        throw new ApiError(401, 'login_required', 'Please log in.');
    }
    return (int) $_SESSION['user_id'];
}

/** Run one query with bound parameters. */
function query($sql, array $params = [])
{
    $stmt = db()->prepare($sql);
    $stmt->execute($params);
    return $stmt;
}

/** All-or-nothing writes. */
function transaction(callable $work)
{
    $pdo = db();
    $pdo->beginTransaction();
    try {
        $result = $work();
        $pdo->commit();
        return $result;
    } catch (Throwable $e) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        throw $e;
    }
}

/** Serialize a player's writes (call inside a transaction). */
function lock_user($userId)
{
    if (!query('SELECT id FROM users WHERE id = ? FOR UPDATE', [$userId])->fetch()) {
        throw new ApiError(401, 'login_required', 'Please log in.');
    }
}

function log_event($sessionId, $type)
{
    query('INSERT INTO game_events (session_id, event_type) VALUES (?, ?)', [$sessionId, $type]);
}

// ---- Board rules (0 is the empty space) ------------------------------------

function solved_board($size)
{
    $board = range(1, $size * $size - 1);
    $board[] = 0;
    return $board;
}

/** Legal move: any tile in the blank's row or column (a row/column slide). */
function is_legal_move($pos, $blank, $size)
{
    if ($pos < 0 || $pos >= $size * $size || $pos === $blank) {
        return false;
    }
    return intdiv($pos, $size) === intdiv($blank, $size) || $pos % $size === $blank % $size;
}

/** Slide every tile between $pos and the blank one step; the blank ends at $pos. */
function apply_move(array &$board, &$blank, $pos, $size)
{
    $sameRow = intdiv($pos, $size) === intdiv($blank, $size);
    $step = ($sameRow ? 1 : $size) * ($pos > $blank ? 1 : -1);
    while ($blank !== $pos) {
        $board[$blank] = $board[$blank + $step];
        $blank += $step;
    }
    $board[$blank] = 0;
}

/** Replay clicked positions from a starting board. Rejects the whole list on any illegal move. */
function replay_moves(array $board, $moves, $size)
{
    if (!is_array($moves) || count($moves) > MAX_MOVES) {
        throw new ApiError(422, 'invalid_field', "Field 'moves' must be an array of at most " . MAX_MOVES . ' positions.');
    }
    $blank = array_search(0, $board, true);
    foreach ($moves as $i => $pos) {
        if (!is_int($pos) || !is_legal_move($pos, $blank, $size)) {
            throw new ApiError(422, 'illegal_move', "Move #$i is not legal.");
        }
        apply_move($board, $blank, $pos, $size);
    }
    return $board;
}

// SCORING THRESHOLDS

function shuffle_depth($size, $difficulty)
{
    $depths = ['easy' => 2 * $size, 'medium' => $size * $size, 'hard' => 4 * $size * $size];
    return $depths[$difficulty];
}

function par_for($size, $difficulty)
{
    $moves = min(3 * shuffle_depth($size, $difficulty), 2 * $size * $size * $size);
    return ['moves' => $moves, 'seconds' => 3 * $moves + 10];
}
