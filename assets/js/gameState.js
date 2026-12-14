/*
 * gameState.js — Current board, moves, session state and completion detection,
 * plus the guest-mode history store.
 *
 * Run lifecycle in the browser:
 *
 *   idle ──startRun()──▶ playing ──(move that leaves the board solved)──▶ submitting
 *                          │                                                  │
 *                          └──abandon()──▶ (cleared)          accepted ◀──────┤ completion step
 *                                                             rejected ◀──────┘ (server / guest backend)
 *
 * The browser only DETECTS a solved board. It never marks a run completed on its
 * own: it hands the list of clicked positions to the completion step —
 * complete_game() on the server for logged-in players (which replays every
 * move, confirms the board is solved and timestamps the run inside one
 * transaction), or LocalBackend.complete() for guests (which does the same
 * replay). Only an accepted completion becomes an adaptation input.
 */
(function (global) {
    'use strict';

    const Puzzle = global.Puzzle;

    class Emitter {
        constructor() { this._h = {}; }
        on(evt, fn) { (this._h[evt] = this._h[evt] || []).push(fn); return this; }
        emit(evt, payload) { (this._h[evt] || []).forEach(fn => { try { fn(payload); } catch (e) { console.error(e); } }); }
    }

    class GameState extends Emitter {
        constructor(storageKey) {
            super();
            this.storageKey = storageKey || 'santa.guest';
            this.current = null;
        }

        /* ---------------- queries ---------------- */
        get status() { return this.current ? this.current.status : 'idle'; }
        isPlaying() { return !!this.current && this.current.status === 'playing'; }
        isSubmitting() { return !!this.current && this.current.status === 'submitting'; }
        get board() { return this.current ? this.current.board : null; }
        get size() { return this.current ? this.current.size : null; }
        get moves() { return this.current ? this.current.moves.slice() : []; }

        movableIndices() {
            return this.isPlaying() ? Puzzle.movableIndices(this.current.board, this.current.size) : [];
        }

        snapshot() {
            const c = this.current;
            if (!c) return null;
            return {
                game: c.game,
                board: c.board.slice(),
                size: c.size,
                moveCount: c.moves.length,
                hintsUsed: c.hintsUsed,
                previewsUsed: c.previewsUsed,
                progress: Puzzle.progress(c.board),
                status: c.status
            };
        }

        /* ---------------- transitions ---------------- */

        /**
         * @param game   what the backend returned from "start" (game_id, size, difficulty, par, …)
         * @param board  starting board (flat array, 0 = gap)
         */
        startRun(game, board) {
            if (this.current && this.current.status === 'playing') throw new Error('A run is already in progress.');
            this.current = {
                game: game,
                size: Number(game.size),
                initialBoard: board.slice(),
                board: board.slice(),
                moves: [],
                hintsUsed: 0,
                previewsUsed: 0,
                status: 'playing'
            };
            this._persist();
            this.emit('run:started', this.current);
            return this.current;
        }

        /**
         * Apply one click. Returns {ok, slide, solved}. A solving move switches
         * the run to "submitting" and freezes the board; it does not complete it.
         */
        applyMove(tileIndex) {
            const c = this.current;
            if (!c || c.status !== 'playing') return { ok: false, reason: 'not-playing' };
            const res = Puzzle.slide(c.board, c.size, tileIndex);
            if (!res) return { ok: false, reason: 'illegal' };
            c.board = res.board;
            c.moves.push(tileIndex);
            const solved = Puzzle.isSolved(c.board);
            if (solved) c.status = 'submitting';
            this._persist();
            this.emit('move', { slide: res, solved: solved });
            return { ok: true, slide: res, solved: solved };
        }

        recordAssist(kind) {
            if (!this.current) return;
            if (kind === 'hint') this.current.hintsUsed++;
            if (kind === 'preview') this.current.previewsUsed++;
            this._persist();
        }

        /** The completion step accepted the run. Clears it and returns the finished state. */
        completionAccepted() {
            const c = this.current;
            this.current = null;
            this._persist();
            return c;
        }

        /** The completion step refused the run (e.g. moves didn't replay to solved). */
        completionRejected() {
            const c = this.current;
            this.current = null;
            this._persist();
            return c;
        }

        abandon() {
            const c = this.current;
            if (!c) return null;
            this.current = null;
            this._persist();
            return c;
        }

        /* ---------------- persistence of the active run ---------------- */
        _persist() {
            try {
                if (!this.current) global.localStorage.removeItem(this.storageKey + '.active');
                else global.localStorage.setItem(this.storageKey + '.active', JSON.stringify(this.current));
            } catch (e) { /* storage disabled: still playable */ }
        }

        /** A run left behind by a closed tab (playing or waiting to be confirmed). */
        takeLeftover() {
            let c = null;
            try { c = JSON.parse(global.localStorage.getItem(this.storageKey + '.active') || 'null'); } catch (e) { c = null; }
            try { global.localStorage.removeItem(this.storageKey + '.active'); } catch (e) { /* ignore */ }
            return c && c.game ? c : null;
        }

        /** Put a solved-but-unconfirmed run back so its completion can be retried. */
        restoreSubmitting(c) {
            this.current = c;
            this.current.status = 'submitting';
            this._persist();
        }
    }

    /**
     * Guest history (no account): stored in this browser only, in the same
     * shape the server's get_games.php returns, so one rule and one analytics
     * view work for both.
     */
    class LocalHistory {
        constructor(key) {
            this.key = key || 'santa.guest.runs';
            try { this.runs = JSON.parse(global.localStorage.getItem(this.key) || '[]'); } catch (e) { this.runs = []; }
            if (!Array.isArray(this.runs)) this.runs = [];
        }
        all() { return this.runs.slice(); }
        nextId() { return this.runs.reduce((m, r) => Math.max(m, Number(r.game_id) || 0), 0) + 1; }
        add(run) { this.runs.push(run); this._save(); return run; }
        update(gameId, patch) {
            const r = this.runs.find(x => x.game_id === gameId);
            if (r) { Object.assign(r, patch); this._save(); }
            return r;
        }
        find(gameId) { return this.runs.find(x => x.game_id === gameId) || null; }
        _save() {
            try { global.localStorage.setItem(this.key, JSON.stringify(this.runs.slice(-300))); } catch (e) { /* ignore */ }
        }
    }

    global.GameState = GameState;
    global.LocalHistory = LocalHistory;
})(window);
