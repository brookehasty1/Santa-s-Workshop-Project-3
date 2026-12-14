/*
 * auth.js — Log in, sign up and log out through api/auth.php.
 * Loaded on every page (for the "Log out" button) and drives the forms on login.php.
 */
(function () {
    'use strict';

    async function call(body) {
        let res, data = null;
        try {
            res = await fetch('api/auth.php', {
                method: 'POST',
                credentials: 'same-origin',
                headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
                body: JSON.stringify(body)
            });
            data = await res.json();
        } catch (e) {
            throw new Error(res ? 'The server sent an unexpected reply.' : 'Could not reach the server.');
        }
        if (!res.ok || !data || data.ok === false) {
            throw new Error((data && data.error && data.error.message) || 'Something went wrong (HTTP ' + res.status + ').');
        }
        return data.data;
    }

    function nextUrl() {
        const next = new URLSearchParams(location.search).get('next') || 'game.php';
        // only allow our own pages
        return /^[a-z_]+\.php(\?[\w=&%-]*)?(#[\w-]*)?$/i.test(next) ? next : 'game.php';
    }

    document.addEventListener('click', async e => {
        const btn = e.target.closest('[data-logout]');
        if (!btn) return;
        btn.disabled = true;
        try {
            await call({ action: 'logout' });
        } catch (err) { /* still leave the page; the session may already be gone */ }
        location.href = 'index.php';
    });

    function bindForm(form, action) {
        if (!form) return;
        const msg = form.querySelector('.form-message');
        form.addEventListener('submit', async e => {
            e.preventDefault();
            const username = form.elements.username.value.trim();
            const password = form.elements.password.value;
            msg.textContent = '';
            msg.className = 'form-message';
            if (action === 'register' && form.elements.confirm && password !== form.elements.confirm.value) {
                msg.textContent = 'The two passwords don\'t match.';
                msg.classList.add('is-error');
                return;
            }
            const submit = form.querySelector('[type="submit"]');
            submit.disabled = true;
            try {
                await call({ action: action, username: username, password: password });
                msg.textContent = action === 'register' ? 'Account created! Taking you to the workshop…' : 'Welcome back! Taking you to the workshop…';
                msg.classList.add('is-ok');
                location.href = nextUrl();
            } catch (err) {
                msg.textContent = err.message;
                msg.classList.add('is-error');
                submit.disabled = false;
            }
        });
    }

    document.addEventListener('DOMContentLoaded', () => {
        bindForm(document.getElementById('login-form'), 'login');
        bindForm(document.getElementById('register-form'), 'register');
    });
})();
