<?php
// MySQL connection. 

function db_config()
{
    $file = __DIR__ . '/config.local.php';
    $local = is_file($file) ? require $file : [];
    $get = function ($key, $default) use ($local) {
        if (isset($local[$key])) {
            return $local[$key];
        }
        $env = getenv($key);
        return $env !== false ? $env : $default;
    };
    return [
        'host' => $get('DB_HOST', 'localhost'),
        'name' => $get('DB_NAME', 'santas_workshop'),
        'user' => $get('DB_USER', ''),
        'pass' => $get('DB_PASS', ''),
        // Set to '1' to rehearse a database outage without touching the server.
        'down' => $get('DB_SIMULATE_DOWN', '0') === '1',
    ];
}

/** Shared PDO connection. Throws PDOException if MySQL is unreachable. */
function db()
{
    static $pdo = null;
    if ($pdo === null) {
        $c = db_config();
        if ($c['down']) {
            throw new PDOException('Simulated database outage');
        }
        $pdo = new PDO(
            "mysql:host={$c['host']};dbname={$c['name']};charset=utf8mb4",
            $c['user'],
            $c['pass'],
            [
                PDO::ATTR_ERRMODE            => PDO::ERRMODE_EXCEPTION,
                PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
                PDO::ATTR_EMULATE_PREPARES   => false,
                PDO::ATTR_TIMEOUT            => 5,
            ]
        );
        $pdo->exec("SET time_zone = '+00:00'");
    }
    return $pdo;
}
