<?php
/*
 * index.php — Homepage and game navigation for Santa's Workshop.
 * Logged-in players see their saved progress from the database; guests see
 * what's stored in their browser.
 */
declare(strict_types=1);
require_once __DIR__ . '/includes/layout.php';

$user = page_user();
$sizes = [
    ['n' => 3,  'label' => 'Warm-up',    'note' => '8 tiles · story chapter 1'],
    ['n' => 4,  'label' => 'Classic',    'note' => '15 tiles · default'],
    ['n' => 6,  'label' => 'Workshop',   'note' => '35 tiles'],
    ['n' => 8,  'label' => 'Head Elf',   'note' => '63 tiles'],
    ['n' => 10, 'label' => 'North Pole', 'note' => '99 tiles'],
];

page_head("Santa's Workshop · Adaptive Sliding Puzzle", 'home', $user, [],
    "Santa's Workshop — a festive sliding-tile puzzle that adapts to how you play.");
?>
<main id="main" class="container" data-page="home">
    <div id="home-root">

        <section class="hero" aria-labelledby="hero-title">
            <div>
                <p class="eyebrow">Adaptive sliding puzzle · Festive edition</p>
                <h1 id="hero-title">Help Santa put the workshop back together</h1>
                <p class="lead">Santa's plans have been scrambled. Slide whole rows and columns of tiles to rebuild the picture. The workshop learns from every puzzle you finish and makes the next one easier or harder to match you.</p>
                <div class="hero-actions">
                    <a class="btn btn-primary btn-lg pulse" href="game.php">▶ Play now</a>
                    <?php if (!$user): ?>
                        <a class="btn btn-lg" href="login.php">Log in to save progress</a>
                    <?php else: ?>
                        <a class="btn btn-lg" href="leaderboard.php">🏆 Leaderboard</a>
                    <?php endif; ?>
                </div>
                <p class="hero-next" id="home-next">Loading your progress…</p>
                <p class="hero-next"><span class="theme-chip" id="home-theme">🎅 Santa's Workshop</span></p>
            </div>
            <div class="hero-art" id="home-hero-art" role="img" aria-label="The workshop picture you'll rebuild: a cosy workshop, a decorated tree, presents and a snowman under the night sky"></div>
        </section>

        <section class="section" aria-labelledby="sizes-title">
            <div class="section-head">
                <h2 id="sizes-title">Choose a board</h2>
                <p class="muted small">Each size keeps its own difficulty: Easy, Medium or Hard.</p>
            </div>
            <div class="size-picker">
                <?php foreach ($sizes as $s): ?>
                    <a class="size-card<?= $s['n'] === 4 ? ' is-default' : '' ?>" href="game.php?size=<?= (int) $s['n'] ?>">
                        <span class="size-num"><?= (int) $s['n'] ?>×<?= (int) $s['n'] ?></span>
                        <strong><?= h($s['label']) ?></strong>
                        <span class="muted small"><?= h($s['note']) ?></span>
                    </a>
                <?php endforeach; ?>
            </div>
        </section>

        <section class="section" aria-labelledby="progress-title">
            <div class="section-head">
                <h2 id="progress-title">Your progress</h2>
                <a href="game.php#stats" class="small">Full statistics →</a>
            </div>
            <div class="home-stats" id="home-stats" aria-live="polite"></div>
        </section>

        <section class="section two-col">
            <div class="panel">
                <h3><span aria-hidden="true">📖</span> Christmas story</h3>
                <div id="home-story"></div>
            </div>
            <div class="panel">
                <h3><span aria-hidden="true">🎁</span> Gift shelf</h3>
                <p class="muted small">One of each gift, awarded for real achievements on completed puzzles.</p>
                <ul class="gift-shelf" id="home-gifts"></ul>
            </div>
        </section>

        <section class="section" aria-labelledby="how-title">
            <h2 id="how-title">How the workshop works</h2>
            <div class="feature-grid">
                <article class="card feature">
                    <h3><span aria-hidden="true">🧠</span> Learns from finished puzzles</h3>
                    <p class="small">Your last three solves on a board are rated against par moves and par time. Do well and the next one gets harder; struggle and it gets easier. Puzzles you abandon never count.</p>
                </article>
                <article class="card feature">
                    <h3><span aria-hidden="true">↔️</span> Row &amp; column slides</h3>
                    <p class="small">Click any glowing tile in the gap's row or column to slide the whole line. Arrow keys work too. Boards from 3×3 to 10×10.</p>
                </article>
                <article class="card feature">
                    <h3><span aria-hidden="true">🪄</span> Magic hints &amp; previews</h3>
                    <p class="small">Easy puzzles give you 3 of each, Hard just 1. Solve with no help to earn stored magic that carries over to later puzzles.</p>
                </article>
                <article class="card feature">
                    <h3><span aria-hidden="true">✅</span> Checked by the server</h3>
                    <p class="small">When you're logged in, the server replays every move and times each puzzle itself, so results on the leaderboard are real.</p>
                </article>
            </div>
        </section>
    </div>
</main>
<?php
page_foot([
    'assets/js/puzzle.js', 'assets/js/adaptive.js', 'assets/js/gameState.js', 'assets/js/timer.js',
    'assets/js/themes.js', 'assets/js/powerups.js', 'assets/js/analytics.js', 'assets/js/audio.js', 'assets/js/game.js',
]);
