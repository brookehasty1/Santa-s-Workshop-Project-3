/*
 * timer.js — Dynamic game timer.
 *
 * Counts play time up against the par time for the puzzle (par from the
 * server's par_for()) and changes mood as it goes (calm → warm → hot → over par)
 * with a progress ring.
 *
 * The on-screen clock is for the player only. The official duration of a run is
 * measured by the database clock between "start" and "complete", and the timer
 * never ends a run: there is no time limit and passing par changes the display only.
 */
(function (global) {
    'use strict';

    const now = () => (global.performance ? global.performance.now() : Date.now());

    function fmt(ms) {
        const total = Math.max(0, Math.floor(ms / 1000));
        const m = Math.floor(total / 60);
        const s = total % 60;
        return (m < 10 ? '0' : '') + m + ':' + (s < 10 ? '0' : '') + s;
    }

    class GameTimer {
        /**
         * @param {object} els  { root, text, par, ring } DOM elements (any may be missing)
         * @param {function} onTick  called ~4x/s with (elapsedMs, ratio)
         */
        constructor(els, onTick) {
            this.els = els || {};
            this.onTick = onTick || function () {};
            this.parMs = 0;
            this._accum = 0;
            this._since = null;
            this._pauses = new Set();
            this._interval = null;
            this.running = false;
            this._render();
        }

        start(parMs) {
            this.stop();
            this.parMs = parMs || 0;
            this._accum = 0;
            this._pauses.clear();
            this._since = now();
            this.running = true;
            this._interval = global.setInterval(() => this._tick(), 250);
            this._render();
        }

        /** Stop measuring and freeze the display at the final time. */
        stop() {
            if (this._since != null) this._accum += now() - this._since;
            this._since = null;
            this.running = false;
            if (this._interval) global.clearInterval(this._interval);
            this._interval = null;
            this._pauses.clear();
            this._render();
        }

        reset() {
            this.stop();
            this._accum = 0;
            this.parMs = 0;
            this._render();
        }

        pause(reason) {
            if (!this.running) return;
            const wasRunning = this._pauses.size === 0;
            this._pauses.add(reason || 'manual');
            if (wasRunning && this._since != null) {
                this._accum += now() - this._since;
                this._since = null;
            }
            this._render();
        }

        resume(reason) {
            if (!this.running) return;
            this._pauses.delete(reason || 'manual');
            if (this._pauses.size === 0 && this._since == null) this._since = now();
            this._render();
        }

        isPaused() {
            return this._pauses.size > 0;
        }

        elapsedMs() {
            return this._accum + (this._since != null ? now() - this._since : 0);
        }

        /** elapsed / par (0 when no par). */
        ratio() {
            return this.parMs ? this.elapsedMs() / this.parMs : 0;
        }

        mood() {
            const r = this.ratio();
            if (!this.parMs) return 'calm';
            if (r < 0.6) return 'calm';
            if (r < 0.85) return 'warm';
            if (r <= 1) return 'hot';
            return 'over';
        }

        _tick() {
            this._render();
            this.onTick(this.elapsedMs(), this.ratio());
        }

        _setClass(cls, on) {
            if (this.els.root) this.els.root.classList.toggle(cls, on);
        }

        _render() {
            const e = this.els;
            const elapsed = this.elapsedMs();
            if (e.text) e.text.textContent = fmt(elapsed);
            if (e.par) e.par.textContent = this.parMs ? 'par ' + fmt(this.parMs) : 'par --:--';
            if (e.root) {
                e.root.dataset.mood = this.mood();
                e.root.classList.toggle('is-paused', this.isPaused());
            }
            if (e.ring) {
                const C = 2 * Math.PI * 26; // r=26 in the SVG
                const frac = this.parMs ? Math.min(1, elapsed / this.parMs) : 0;
                e.ring.style.strokeDasharray = C.toFixed(2);
                e.ring.style.strokeDashoffset = (C * (1 - frac)).toFixed(2);
            }
        }
    }

    GameTimer.format = fmt;
    global.GameTimer = GameTimer;
})(window);
