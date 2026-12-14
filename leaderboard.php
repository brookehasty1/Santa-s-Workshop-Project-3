<?php
// Ranked completed games for one board size, difficulty and assistance class.
require_once __DIR__ . '/includes/functions.php';
ini_set('display_errors', '0');

function pick($key, array $allowed, $default)
{
    $v = isset($_GET[$key]) && is_string($_GET[$key]) ? $_GET[$key] : null;
    return in_array($v, $allowed, true) ? $v : $default;
}

function h($value)
{
    return htmlspecialchars((string) $value, ENT_QUOTES, 'UTF-8');
}

function label($value)
{
    return ucwords(str_replace('_', ' ', $value));
}

$size = (int) pick('size', array_map('strval', BOARD_SIZES), '4');
$difficulty = pick('difficulty', DIFFICULTIES, 'easy');
$mode = pick('mode', array_merge(['all'], MODES), 'all');
$assist = pick('assist', ['none', 'used'], 'none');

$rows = [];
$unavailable = false;
try {
    $sql = "SELECT u.username, s.mode, s.move_count, s.duration_ms, s.finished_at
              FROM game_sessions s
              JOIN puzzles p ON p.id = s.puzzle_id
              JOIN users u ON u.id = s.user_id
             WHERE s.status = 'completed' AND s.difficulty_source <> 'replay'
               AND p.board_size = ? AND p.difficulty = ?
               AND (s.hints_used + s.previews_used > 0) = ?";
    $params = [$size, $difficulty, $assist === 'used' ? 1 : 0];
    if ($mode !== 'all') {
        $sql .= ' AND s.mode = ?';
        $params[] = $mode;
    }
    // Fastest first; ties: fewer moves, earlier finish, lower id.
    $sql .= ' ORDER BY s.duration_ms, s.move_count, s.finished_at, s.id LIMIT 25';
    $rows = query($sql, $params)->fetchAll();
} catch (PDOException $e) {
    error_log('Leaderboard DB error: ' . $e->getMessage());
    $unavailable = true;
    http_response_code(503);
}

function select($name, $text, array $options, $current)
{
    echo '<label for="' . h($name) . '">' . h($text) . '</label> ';
    echo '<select id="' . h($name) . '" name="' . h($name) . '">';
    foreach ($options as $value => $title) {
        $sel = (string) $value === (string) $current ? ' selected' : '';
        echo '<option value="' . h($value) . '"' . $sel . '>' . h($title) . '</option>';
    }
    echo '</select> ';
}
?>
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Leaderboard - Santa's Workshop</title>
  <link rel="stylesheet" href="assets/css/style.css">
  <style>
    .table-scroll { overflow-x: auto; }
    .leaderboard { border-collapse: collapse; width: 100%; }
    .leaderboard th, .leaderboard td { padding: .5rem .75rem; text-align: left; border-bottom: 1px solid currentColor; }
  </style>
</head>
<body>
  <nav><a href="index.php">Home</a> | <a href="game.php">Play</a></nav>
  <main>
    <h1>Leaderboard</h1>
    <form method="get">
      <?php
      select('size', 'Board', array_combine(BOARD_SIZES, array_map(function ($n) { return $n . 'x' . $n; }, BOARD_SIZES)), $size);
      select('difficulty', 'Difficulty', array_combine(DIFFICULTIES, array_map('label', DIFFICULTIES)), $difficulty);
      select('mode', 'Mode', array_merge(['all' => 'All modes'], array_combine(MODES, array_map('label', MODES))), $mode);
      select('assist', 'Assistance', ['none' => 'Unassisted', 'used' => 'Assisted'], $assist);
      ?>
      <button type="submit">Show</button>
    </form>

    <?php if ($unavailable): ?>
      <p role="alert">The leaderboard is unavailable because the database cannot be reached. Please try again later.</p>
    <?php elseif (!$rows): ?>
      <p role="status">No completed games in this category yet.</p>
    <?php else: ?>
      <div class="table-scroll" role="region" aria-label="Leaderboard results" tabindex="0">
        <table class="leaderboard">
          <caption><?= h("{$size}x{$size}, " . label($difficulty) . ', ' . ($assist === 'used' ? 'assisted' : 'unassisted') . ' (' . count($rows) . ' results, fastest first)') ?></caption>
          <thead><tr><th scope="col">Rank</th><th scope="col">Player</th><th scope="col">Mode</th><th scope="col">Time (s)</th><th scope="col">Moves</th><th scope="col">Date (UTC)</th></tr></thead>
          <tbody>
          <?php foreach ($rows as $i => $r): ?>
            <tr>
              <td><?= $i + 1 ?></td>
              <td><?= h($r['username']) ?></td>
              <td><?= h(label($r['mode'])) ?></td>
              <td><?= number_format($r['duration_ms'] / 1000, 2) ?></td>
              <td><?= (int) $r['move_count'] ?></td>
              <td><?= h(substr($r['finished_at'], 0, 16)) ?></td>
            </tr>
          <?php endforeach; ?>
          </tbody>
        </table>
      </div>
    <?php endif; ?>
  </main>
</body>
</html>
