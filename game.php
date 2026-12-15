<?php
/*
 * game.php — Main puzzle game interface for Santa's Workshop.
 *
 * Markup only: assets/js/game.js runs the game. Logged-in players play against
 * the server API in api/ (puzzles, move checking, timing, adaptive rule,
 * rewards, story); guests play the same rules in the browser.
 */
declare(strict_types=1);
require_once __DIR__ . '/includes/layout.php';

$user = page_user();
$sizeOptions = [3 => '3×3', 4 => '4×4 (default)', 6 => '6×6', 8 => '8×8', 10 => '10×10'];
$modeOptions = ['candy_cane' => '🍬 Candy Cane', 'midnight' => '🌙 Midnight', 'fireside' => '🔥 Fireside', 'golden' => '⭐ Golden'];
$themeOptions = [
    'auto'       => 'Auto (your performance & time of day)',
    'workshop'   => "🎅 Santa's Workshop",
    'candy_cane' => '🍬 Candy Cane',
    'aurora'     => '🌌 Northern Lights',
    'fireside'   => '🔥 Fireside',
    'midnight'   => '🌙 Midnight',
    'golden'     => '⭐ Golden',
];

page_head("Play · Santa's Workshop", 'play', $user, ['assets/css/game.css'], "Play Santa's Workshop, an adaptive festive sliding-tile puzzle.");
?>
<noscript>
    <p class="container sync-status" data-kind="error">Santa's Workshop needs JavaScript to run the puzzle.</p>
</noscript>

<main id="main" class="container">
  <div id="game-root" class="game-layout">

    <!-- ===================== play area ===================== -->
    <section class="play-area" aria-label="Puzzle">
        <p class="sync-status" id="sync-status" data-kind="pending" role="status">Getting the workshop ready…</p>

        <div class="hud card" aria-label="Game status">
            <div class="timer" id="timer" data-mood="calm" role="timer" aria-label="Elapsed time">
                <svg viewBox="0 0 68 68" aria-hidden="true">
                    <circle class="ring-bg" cx="34" cy="34" r="26"></circle>
                    <circle class="ring-fg" id="timer-ring" cx="34" cy="34" r="26"></circle>
                </svg>
                <div class="timer-text"><span id="timer-text">00:00</span><span class="timer-par" id="timer-par">par --:--</span></div>
            </div>
            <div class="hud-item">
                <span class="hud-label">Moves</span>
                <span class="hud-value" id="hud-moves">0</span>
            </div>
            <div class="hud-item">
                <span class="hud-label">In place</span>
                <span class="hud-value" id="hud-progress">0%</span>
                <div class="progress-track" aria-hidden="true"><div class="progress-fill" id="hud-progress-bar"></div></div>
            </div>
            <div class="hud-item hud-optional">
                <span class="hud-label">Difficulty</span>
                <span class="hud-value" id="hud-difficulty">Easy</span>
            </div>
            <div class="hud-item hud-optional">
                <span class="hud-label">Board</span>
                <span class="hud-value" id="hud-board">4×4</span>
            </div>
        </div>

        <div class="board-frame" id="board-frame" tabindex="-1">
            <div class="board" id="board" role="group" aria-label="Puzzle board. Click a highlighted tile, or use the arrow keys, to slide tiles into the gap."></div>
            <div class="board-preview" aria-hidden="true" hidden><span class="preview-tag">✨ Preview</span></div>
            <div class="board-overlay" hidden></div>
        </div>

        <div class="play-controls">
            <button type="button" class="btn btn-primary btn-lg" id="btn-start">▶ Start puzzle</button>
            <button type="button" class="btn btn-danger" id="btn-abandon" disabled>🏳️ Give up</button>
            <div class="field">
                <label for="size-select">Board</label>
                <select id="size-select">
                    <?php foreach ($sizeOptions as $value => $label): ?>
                        <option value="<?= (int) $value ?>"><?= h($label) ?></option>
                    <?php endforeach; ?>
                </select>
            </div>
            <div class="field">
                <label for="mode-select">Mode</label>
                <select id="mode-select">
                    <?php foreach ($modeOptions as $value => $label): ?>
                        <option value="<?= h($value) ?>"><?= h($label) ?></option>
                    <?php endforeach; ?>
                </select>
            </div>
            <label class="check-row"><input type="checkbox" id="toggle-numbers" checked> Numbers</label>
        </div>

        <div class="assist-bar" role="group" aria-label="Assistance">
            <button type="button" class="btn btn-sm" id="btn-hint" disabled>🪄 Magic hint <span class="count">–</span></button>
            <button type="button" class="btn btn-sm" id="btn-preview" disabled>🖼️ Preview <span class="count">–</span></button>
            <p class="stored-magic small muted" id="stored-magic"></p>
        </div>
        <p class="key-help muted small">Click a glowing tile in the gap's row or column to slide the whole line · <kbd>←</kbd><kbd>↑</kbd><kbd>→</kbd><kbd>↓</kbd> slide a neighbour · <kbd>H</kbd> hint</p>
    </section>

    <!-- ===================== side panels ===================== -->
    <aside class="side" aria-label="Game panels">
        <section class="panel adaptation" aria-labelledby="adapt-title">
            <h3 id="adapt-title"><span aria-hidden="true">🧠</span> Adaptive difficulty</h3>
            <div id="adaptation-panel" aria-live="polite"></div>
        </section>

        <section class="panel" aria-labelledby="look-title">
            <h3 id="look-title"><span aria-hidden="true">🎶</span> Sound &amp; look</h3>
            <div class="audio-row">
                <button type="button" class="btn btn-sm" id="btn-music" aria-pressed="false"><span aria-hidden="true">🎵</span> <span class="label">Play music</span></button>
                <button type="button" class="btn btn-sm" id="btn-sfx" aria-pressed="true"><span aria-hidden="true">🔔</span> <span class="label">Sounds on</span></button>
                <button type="button" class="btn btn-sm" id="btn-effects" aria-pressed="true"><span aria-hidden="true">❄️</span> <span class="label">Effects on</span></button>
            </div>
            <div class="field">
                <label for="theme-select">Theme</label>
                <select id="theme-select">
                    <?php foreach ($themeOptions as $value => $label): ?>
                        <option value="<?= h($value) ?>"><?= h($label) ?></option>
                    <?php endforeach; ?>
                </select>
            </div>
            <p class="theme-label" id="theme-label"></p>
        </section>

        <section class="panel" aria-labelledby="story-title">
            <h3 id="story-title"><span aria-hidden="true">📖</span> Christmas story</h3>
            <div id="story-panel"></div>
        </section>

        <section class="panel" aria-labelledby="gift-title">
            <h3 id="gift-title"><span aria-hidden="true">🎁</span> Gift shelf</h3>
            <ul class="gift-shelf" id="gift-shelf"></ul>
        </section>
    </aside>

    <!-- ===================== analytics ===================== -->
    <section class="stats-area panel" id="stats" aria-labelledby="stats-title">
        <h3 id="stats-title"><span aria-hidden="true">📊</span> Your workshop statistics</h3>
        <div id="analytics-panel"></div>
    </section>
  </div>
</main>

<dialog id="victory-dialog" aria-labelledby="victory-title">
    <div class="dialog-head">
        <p class="eyebrow dialog-eyebrow">Puzzle complete</p>
        <h2 id="victory-title">🎉 Ho ho ho — solved!</h2>
    </div>
    <div class="dialog-body" id="victory-body"></div>
    <div class="dialog-actions">
        <button type="button" class="btn" id="victory-close">Admire my work</button>
        <button type="button" class="btn btn-primary" id="victory-next" autofocus>Next puzzle →</button>
    </div>
</dialog>

<div class="sr-only" id="live-region" aria-live="polite" aria-atomic="true"></div>
<div class="toast-region" id="toast" aria-live="polite"></div>
<?php
page_foot([
    'assets/js/puzzle.js', 'assets/js/adaptive.js', 'assets/js/gameState.js', 'assets/js/timer.js',
    'assets/js/audio.js', 'assets/js/themes.js', 'assets/js/powerups.js', 'assets/js/analytics.js', 'assets/js/game.js',
], 'Tip: puzzles you give up on are kept in your history but never change your difficulty — only finished puzzles teach the workshop.');
