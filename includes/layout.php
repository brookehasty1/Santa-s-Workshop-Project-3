<?php
// Shared page shell: session, header/navigation and footer for every page.
declare(strict_types=1);

require_once __DIR__ . '/functions.php';

const ASSET_VERSION = '2.0.0';

if (!function_exists('h')) {
    function h($value): string
    {
        return htmlspecialchars((string) $value, ENT_QUOTES, 'UTF-8');
    }
}

/** The logged-in player for this request, or null. Never touches the database unless needed. */
function page_user(): ?array
{
    start_session();
    if (empty($_SESSION['user_id'])) {
        return null;
    }
    $id = (int) $_SESSION['user_id'];
    if (empty($_SESSION['username'])) {
        try {
            $name = query('SELECT username FROM users WHERE id = ?', [$id])->fetchColumn();
            if ($name === false) {
                return null; // account no longer exists
            }
            $_SESSION['username'] = $name;
        } catch (PDOException $e) {
            $_SESSION['username'] = 'player';
        }
    }
    return ['id' => $id, 'username' => (string) $_SESSION['username']];
}

function asset(string $path): string
{
    return h($path . '?v=' . ASSET_VERSION);
}

/**
 * @param string $active  'home' | 'play' | 'leaderboard' | 'login'
 * @param array  $css     extra stylesheets after style.css
 */
function page_head(string $title, string $active, ?array $user, array $css = [], string $description = ''): void
{
    $config = ['apiBase' => 'api/', 'user' => $user];
    $flags = JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT | JSON_UNESCAPED_UNICODE;
    $nav = [
        'home'        => ['index.php', 'Home'],
        'play'        => ['game.php', 'Play'],
        'leaderboard' => ['leaderboard.php', 'Leaderboard'],
        'stats'       => ['game.php#stats', 'My stats'],
    ];
    ?>
<!DOCTYPE html>
<html lang="en" data-theme="workshop">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <?php if ($description !== ''): ?><meta name="description" content="<?= h($description) ?>"><?php endif; ?>
    <title><?= h($title) ?></title>
    <link rel="icon" href="data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'><text y='.9em' font-size='90'>🎅</text></svg>">
    <link rel="stylesheet" href="<?= asset('assets/css/themes.css') ?>">
    <link rel="stylesheet" href="<?= asset('assets/css/style.css') ?>">
    <?php foreach ($css as $file): ?>
    <link rel="stylesheet" href="<?= asset($file) ?>">
    <?php endforeach; ?>
    <link rel="stylesheet" href="<?= asset('assets/css/animations.css') ?>">
    <script>window.SANTA_CONFIG = <?= json_encode($config, $flags) ?>;</script>
</head>
<body>
<a class="skip-link" href="#main">Skip to content</a>
<header class="site-header">
    <div class="container">
        <a class="brand" href="index.php"><span class="brand-mark" aria-hidden="true">🎅</span> Santa's Workshop</a>
        <nav class="site-nav" aria-label="Main">
            <ul>
                <?php foreach ($nav as $key => [$href, $label]): ?>
                    <li><a href="<?= h($href) ?>"<?= $key === $active ? ' aria-current="page"' : '' ?>><?= h($label) ?></a></li>
                <?php endforeach; ?>
            </ul>
        </nav>
        <div class="user-chip">
            <?php if ($user): ?>
                <span aria-hidden="true">🧝</span> <span><?= h($user['username']) ?></span>
                <button type="button" class="btn btn-sm btn-ghost" data-logout>Log out</button>
            <?php else: ?>
                <span aria-hidden="true">👤</span> <span>Guest</span>
                <a class="btn btn-sm btn-primary" href="login.php"<?= $active === 'login' ? ' aria-current="page"' : '' ?>>Log in</a>
            <?php endif; ?>
        </div>
    </div>
</header>
    <?php
}

/** @param array $scripts  JS files in load order */
function page_foot(array $scripts = [], string $footerText = ''): void
{
    ?>
<footer class="site-footer">
    <div class="container">
        <p><?= h($footerText !== '' ? $footerText : "Santa's Workshop · PHP, MySQL and vanilla JavaScript. Music and pictures are generated in your browser.") ?></p>
    </div>
</footer>
<script src="<?= asset('assets/js/auth.js') ?>"></script>
<?php foreach ($scripts as $file): ?>
<script src="<?= asset($file) ?>"></script>
<?php endforeach; ?>
</body>
</html>
    <?php
}
