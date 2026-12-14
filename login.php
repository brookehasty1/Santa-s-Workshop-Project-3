<?php
/*
 * login.php — Log in or create an account. The forms post JSON to
 * api/auth.php (see assets/js/auth.js); passwords are hashed on the server.
 */
declare(strict_types=1);
require_once __DIR__ . '/includes/layout.php';

$user = page_user();
page_head("Log in · Santa's Workshop", 'login', $user, [], 'Log in or sign up to save your Santa\'s Workshop progress.');
?>
<main id="main" class="container auth-page">
    <?php if ($user): ?>
        <section class="panel auth-card">
            <h1>You're logged in</h1>
            <p>Signed in as <b><?= h($user['username']) ?></b>.</p>
            <p><a class="btn btn-primary" href="game.php">▶ Play</a> <button type="button" class="btn" data-logout>Log out</button></p>
        </section>
    <?php else: ?>
        <div class="auth-intro">
            <h1>Join the workshop</h1>
            <p class="muted">Log in to save every puzzle to the database, keep your difficulty between visits, collect gifts and follow Santa's story. You can also <a href="game.php">play as a guest</a>.</p>
        </div>
        <div class="auth-grid">
            <section class="panel auth-card" aria-labelledby="login-title">
                <h2 id="login-title">Log in</h2>
                <form id="login-form" novalidate>
                    <div class="field">
                        <label for="login-username">Username</label>
                        <input type="text" id="login-username" name="username" autocomplete="username" required minlength="3" maxlength="24" pattern="[A-Za-z0-9_]{3,24}">
                    </div>
                    <div class="field">
                        <label for="login-password">Password</label>
                        <input type="password" id="login-password" name="password" autocomplete="current-password" required minlength="8" maxlength="72">
                    </div>
                    <button type="submit" class="btn btn-primary">Log in</button>
                    <p class="form-message" role="status" aria-live="polite"></p>
                </form>
            </section>

            <section class="panel auth-card" id="register" aria-labelledby="register-title">
                <h2 id="register-title">Create an account</h2>
                <form id="register-form" novalidate>
                    <div class="field">
                        <label for="reg-username">Username</label>
                        <input type="text" id="reg-username" name="username" autocomplete="username" required minlength="3" maxlength="24" pattern="[A-Za-z0-9_]{3,24}" aria-describedby="reg-username-help">
                        <span class="small muted" id="reg-username-help">3–24 letters, digits or underscores.</span>
                    </div>
                    <div class="field">
                        <label for="reg-password">Password</label>
                        <input type="password" id="reg-password" name="password" autocomplete="new-password" required minlength="8" maxlength="72" aria-describedby="reg-password-help">
                        <span class="small muted" id="reg-password-help">At least 8 characters.</span>
                    </div>
                    <div class="field">
                        <label for="reg-confirm">Confirm password</label>
                        <input type="password" id="reg-confirm" name="confirm" autocomplete="new-password" required minlength="8" maxlength="72">
                    </div>
                    <button type="submit" class="btn btn-primary">Sign up</button>
                    <p class="form-message" role="status" aria-live="polite"></p>
                </form>
            </section>
        </div>
    <?php endif; ?>
</main>
<?php page_foot(); ?>
