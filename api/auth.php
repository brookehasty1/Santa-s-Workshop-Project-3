<?php
// Register, log in/out, current user, preferences.
require_once __DIR__ . '/../includes/functions.php';

function current_user($userId)
{
    $user = query('SELECT id, username FROM users WHERE id = ?', [$userId])->fetch();
    if (!$user) {
        throw new ApiError(401, 'login_required', 'Please log in.');
    }
    $prefs = query('SELECT color_scheme, sound_enabled, preferred_size, preferred_mode
                      FROM user_preferences WHERE user_id = ?', [$userId])->fetch();
    return ['user' => $user, 'preferences' => $prefs ?: null];
}

api_run(['GET', 'POST'], function ($method) {
    if ($method === 'GET') {
        return current_user(require_login());
    }
    $in = read_json();
    $action = need_choice($in, 'action', ['register', 'login', 'logout', 'preferences']);

    if ($action === 'logout') {
        $_SESSION = [];
        session_regenerate_id(true);
        return ['logged_out' => true];
    }

    if ($action === 'preferences') {
        $userId = require_login();
        $scheme = need_choice($in, 'color_scheme', ['day', 'night']);
        $sound = need_choice($in, 'sound_enabled', [true, false]);
        $size = need_choice($in, 'preferred_size', BOARD_SIZES);
        $mode = need_choice($in, 'preferred_mode', MODES);
        query('UPDATE user_preferences SET color_scheme = ?, sound_enabled = ?, preferred_size = ?, preferred_mode = ?
                WHERE user_id = ?', [$scheme, (int) $sound, $size, $mode, $userId]);
        return current_user($userId);
    }

    $name = isset($in['username']) && is_string($in['username']) ? $in['username'] : '';
    $pass = isset($in['password']) && is_string($in['password']) ? $in['password'] : '';
    if (!preg_match('/^[A-Za-z0-9_]{3,24}$/D', $name)) {
        throw new ApiError(422, 'invalid_field', 'Username must be 3-24 letters, digits or underscores.');
    }
    if (strlen($pass) < 8 || strlen($pass) > 72) {
        throw new ApiError(422, 'invalid_field', 'Password must be 8-72 characters.');
    }

    if ($action === 'register') {
        try {
            $userId = transaction(function () use ($name, $pass) {
                query('INSERT INTO users (username, password_hash) VALUES (?, ?)', [$name, password_hash($pass, PASSWORD_DEFAULT)]);
                $id = (int) db()->lastInsertId();
                query('INSERT INTO user_preferences (user_id) VALUES (?)', [$id]);
                return $id;
            });
        } catch (PDOException $e) {
            if ($e->getCode() === '23000') {
                throw new ApiError(409, 'username_taken', 'That username is taken.');
            }
            throw $e;
        }
    } else {
        $row = query('SELECT id, password_hash FROM users WHERE username = ?', [$name])->fetch();
        if (!$row || !password_verify($pass, $row['password_hash'])) {
            throw new ApiError(401, 'bad_credentials', 'Wrong username or password.');
        }
        $userId = (int) $row['id'];
    }
    session_regenerate_id(true);
    $_SESSION['user_id'] = $userId;
    $me = current_user($userId);
    $_SESSION['username'] = $me['user']['username']; // shown in the page header
    return $me;
});
