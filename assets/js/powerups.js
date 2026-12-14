/*
 * powerups.js — Hint interface, puzzle previews, magic assistance effects and
 * the gift shelf.
 *
 * Rules come from includes/reward_functions.php:
 *   • Every run gets an allowance by difficulty: easy 3 hints + 3 previews,
 *     medium 2 + 2, hard 1 + 1.
 *   • Holiday magic: finishing a puzzle with no help earns one stored charge
 *     (alternating hint / preview, max 5 of each). Stored charges are spent
 *     only once the run allowance is used up, and they carry over between runs.
 *   • A magic hint makes the next tile on the way back to solved glow for 4 s;
 *     a preview shows the finished picture for 5 s.
 *   • Any hint or preview marks the run as assisted, so it can't earn a +1
 *     rating, the "Honest Elf Hat" gift, or a stored charge.
 *
 * For logged-in players the server decides everything (powerups.php). Guests
 * use the same allowance locally, without stored charges.
 */
(function (global) {
    'use strict';

    const GIFT_ICONS = {
        first_sleigh: '🛷',
        no_magic: '🎩',
        swift_elf: '⏱️',
        sharp_mover: '🧭',
        big_builder: '🧰',
        three_runs: '🔔'
    };

    function emptyStatus() {
        const z = { run_allowance: 0, used_this_run: 0, run_remaining: 0, stored: 0 };
        return { hint: Object.assign({}, z), preview: Object.assign({}, z) };
    }

    class Assistance {
        /**
         * @param deps { state, view, audio, backend, onChange, onError }
         */
        constructor(deps) {
            this.d = deps;
            this.status = emptyStatus();
            this._hintTimer = null;
            this._previewTimer = null;
            this._busy = false;
        }

        /** Server shape: {hint:{run_allowance, used_this_run, run_remaining, stored}, preview:{…}} */
        setStatus(status) {
            this.status = status || emptyStatus();
            this._changed();
        }

        available(type) {
            const s = this.status[type];
            return s ? s.run_remaining + s.stored : 0;
        }

        clearEffects() {
            if (this._hintTimer) clearTimeout(this._hintTimer);
            if (this._previewTimer) clearTimeout(this._previewTimer);
            this._hintTimer = this._previewTimer = null;
            this._busy = false;
            if (this.d.view) {
                this.d.view.clearHint();
                this.d.view.hidePreview();
            }
            this._changed();
        }

        /** A shown hint is spent once the board changes. */
        onMove() {
            if (this._hintTimer) {
                clearTimeout(this._hintTimer);
                this._hintTimer = null;
                this.d.view.clearHint();
                this._changed();
            }
        }

        async use(type) {
            const s = this.d.state;
            if (!s.isPlaying() || this._busy) return false;
            if (type === 'hint' && this._hintTimer) return false;
            if (type === 'preview' && this._previewTimer) return false;
            if (this.available(type) <= 0) {
                this.d.audio.sfx('invalid');
                this.d.view.announce('No ' + type + 's left for this puzzle.');
                return false;
            }
            this._busy = true;
            this._changed();
            let res;
            try {
                res = await this.d.backend.usePowerup(s.current.game, type, s.moves);
            } catch (e) {
                this._busy = false;
                this._changed();
                this.d.audio.sfx('invalid');
                if (this.d.onError) this.d.onError(e, type);
                return false;
            }
            this._busy = false;
            if (!s.isPlaying()) { this._changed(); return false; } // run ended meanwhile
            s.recordAssist(type);
            this.setStatus(res.powerups);
            const ms = (res.effect.display_seconds || global.Adaptive.DISPLAY_SECONDS[type]) * 1000;

            if (type === 'hint') {
                this.d.view.showHint(res.effect.move, ms);
                this.d.audio.sfx('hint');
                this._hintTimer = setTimeout(() => {
                    this._hintTimer = null;
                    this.d.view.clearHint();
                    this._changed();
                }, ms);
            } else {
                this.d.view.showPreview(ms);
                this.d.audio.sfx('preview');
                this._previewTimer = setTimeout(() => {
                    this._previewTimer = null;
                    this.d.view.hidePreview();
                    this._changed();
                }, ms);
            }
            this._changed();
            return true;
        }

        useHint() { return this.use('hint'); }
        usePreview() { return this.use('preview'); }

        _changed() {
            if (this.d.onChange) this.d.onChange(this);
        }

        /* ---------------- rendering ---------------- */
        render(els) {
            const playing = this.d.state.isPlaying();
            [['hint', els.hint, this._hintTimer], ['preview', els.preview, this._previewTimer]].forEach(([type, btn, active]) => {
                if (!btn) return;
                const st = this.status[type];
                btn.disabled = !playing || this._busy || !!active || this.available(type) <= 0;
                btn.querySelector('.count').textContent = playing ? String(this.available(type)) : '–';
                btn.title = playing
                    ? st.run_remaining + ' left this run' + (st.stored ? ' + ' + st.stored + ' stored magic' : '')
                    : 'Start a puzzle to use ' + type + 's';
            });
            if (els.stored) {
                const st = this.status;
                els.stored.textContent = '✨ Stored magic: ' + st.hint.stored + ' hint' + (st.hint.stored === 1 ? '' : 's') +
                    ' · ' + st.preview.stored + ' preview' + (st.preview.stored === 1 ? '' : 's') + ' — earned by solving with no help';
            }
        }

        /**
         * @param rewards  {catalog:[{code,name,description}], inventory:[{code,…}]} from rewards.php
         */
        static renderGifts(el, rewards, opts) {
            if (!el) return;
            opts = opts || {};
            el.innerHTML = '';
            if (!rewards) {
                const li = document.createElement('li');
                li.className = 'gift-note muted small';
                li.innerHTML = opts.guest
                    ? 'Gifts are saved to your account. <a href="login.php">Log in</a> to start collecting them.'
                    : (opts.error ? 'Gifts could not be loaded (' + String(opts.error).replace(/</g, '&lt;') + ').' : 'Loading gifts…');
                el.appendChild(li);
                return;
            }
            const owned = new Set((rewards.inventory || []).map(g => g.code));
            const catalog = rewards.catalog && rewards.catalog.length ? rewards.catalog : rewards.inventory || [];
            catalog.forEach(g => {
                const has = owned.has(g.code);
                const li = document.createElement('li');
                li.className = 'gift' + (has ? ' is-owned' : '');
                li.title = g.name + ' — ' + g.description + (has ? ' ✓' : ' (not yet earned)');
                li.setAttribute('aria-label', li.title);
                li.innerHTML = '<span class="gift-icon" aria-hidden="true"></span><span class="gift-name"></span>';
                li.querySelector('.gift-icon').textContent = has ? (GIFT_ICONS[g.code] || '🎁') : '🎁';
                li.querySelector('.gift-name').textContent = has ? g.name : g.description;
                el.appendChild(li);
            });
        }
    }

    Assistance.GIFT_ICONS = GIFT_ICONS;
    Assistance.emptyStatus = emptyStatus;
    global.Assistance = Assistance;
})(window);
