/*
 * game.js — Main gameplay controller.
 *
 * Two backends with one interface:
 *   ServerBackend  logged-in players. Brooke's PHP API is the source of truth:
 *                  it generates puzzles, re-checks every move, times runs with the
 *                  database clock, applies the adaptive rule, awards gifts,
 *                  stored power-ups and story chapters.
 *   LocalBackend   guests. Same rules (adaptive.js / puzzle.js are copies of the
 *                  PHP), stored in this browser only; no gifts or story.
 *
 * API used (all JSON, {ok:true, data} or {ok:false, error:{code, message}}):
 *   POST api/save_game.php   {action:'start', size, mode, difficulty:'auto'} | {action:'complete', game_id, moves} | {action:'abandon', game_id}
 *   POST api/powerups.php    {game_id, type:'hint'|'preview', moves}
 *   GET  api/get_difficulty.php?size=N   GET api/get_games.php   GET api/get_player_stats.php
 *   GET  api/rewards.php     GET api/story.php     GET|POST api/auth.php
 */
(function (global) {
    'use strict';

    const CFG = global.SANTA_CONFIG || {};
    const $ = id => document.getElementById(id);
    const P = () => global.Puzzle;
    const A = () => global.Adaptive;
    // Game modes (stored with each game by the server). Each one is also a visual theme.
    const MODES = { candy_cane: 'Candy Cane', midnight: 'Midnight', fireside: 'Fireside', golden: 'Golden' };

    /* =============================== API client =============================== */
    class ApiError extends Error {
        constructor(message, status, code, fallback) {
            super(message);
            this.status = status || 0;
            this.code = code || 'network';
            this.fallback = fallback || null;
        }
        /** True when retrying later could succeed (offline, DB down, server error). */
        get retryable() {
            return this.status === 0 || this.status >= 500;
        }
    }

    const Api = {
        base: CFG.apiBase || 'api/',
        lastLatencyMs: null,

        async request(path, body) {
            const t0 = performance.now();
            const opts = { method: body ? 'POST' : 'GET', credentials: 'same-origin', headers: { Accept: 'application/json' } };
            if (body) {
                opts.headers['Content-Type'] = 'application/json';
                opts.body = JSON.stringify(body);
            }
            let res;
            try {
                res = await fetch(this.base + path, opts);
            } catch (e) {
                throw new ApiError('Could not reach the server.', 0, 'network');
            }
            this.lastLatencyMs = Math.round(performance.now() - t0);
            let data = null;
            try { data = await res.json(); } catch (e) { data = null; }
            if (!data) throw new ApiError('The server did not answer with JSON (HTTP ' + res.status + ').', res.status || 500, 'bad_response');
            if (!res.ok || data.ok === false) {
                const err = data.error || {};
                throw new ApiError(err.message || 'HTTP ' + res.status, res.status, err.code, data.fallback);
            }
            return data.data;
        },

        beacon(path, body) {
            if (!navigator.sendBeacon) return false;
            return navigator.sendBeacon(this.base + path, new Blob([JSON.stringify(body)], { type: 'application/json' }));
        }
    };

    const num = v => (v == null || v === '' ? null : Number(v));

    /** get_games.php row → run record (numbers as numbers). */
    function mapGame(g) {
        return {
            game_id: num(g.game_id), puzzle_id: num(g.puzzle_id), size: num(g.size), difficulty: g.difficulty,
            difficulty_source: g.difficulty_source, mode: g.mode, theme: g.theme, status: g.status,
            move_count: num(g.move_count), duration_ms: num(g.duration_ms),
            hints_used: num(g.hints_used) || 0, previews_used: num(g.previews_used) || 0,
            started_at: g.started_at, finished_at: g.finished_at
        };
    }

    /* =============================== backends =============================== */
    class ServerBackend {
        constructor() { this.kind = 'server'; }

        async load(size) {
            const [games, stats, rec, rewards, story, me] = await Promise.all([
                Api.request('get_games.php?per_page=100'),
                Api.request('get_player_stats.php'),
                Api.request('get_difficulty.php?size=' + size),
                Api.request('rewards.php'),
                Api.request('story.php'),
                Api.request('auth.php')
            ]);
            return {
                runs: (games.games || []).map(mapGame),
                totalRuns: games.total,
                stats: stats,
                recommendation: rec,
                theme: rec.theme,
                rewards: rewards,
                story: story,
                preferences: me.preferences || null
            };
        }

        recommend(size) { return Api.request('get_difficulty.php?size=' + size); }

        async start(opts) {
            const d = await Api.request('save_game.php', { action: 'start', size: Number(opts.size), mode: opts.mode, difficulty: 'auto' });
            return {
                game: {
                    game_id: d.game_id, puzzle_id: d.puzzle_id, size: d.size, difficulty: d.difficulty,
                    difficulty_source: d.difficulty_source, mode: d.mode, theme: d.theme, par: d.par
                },
                board: d.board,
                powerups: d.powerups
            };
        }

        usePowerup(game, type, moves) {
            return Api.request('powerups.php', { game_id: game.game_id, type: type, moves: moves });
        }

        complete(game, moves) {
            return Api.request('save_game.php', { action: 'complete', game_id: game.game_id, moves: moves });
        }

        abandon(game) {
            return Api.request('save_game.php', { action: 'abandon', game_id: game.game_id });
        }

        beaconAbandon(game) {
            return Api.beacon('save_game.php', { action: 'abandon', game_id: game.game_id });
        }

        savePreferences(p) {
            return Api.request('auth.php', Object.assign({ action: 'preferences' }, p));
        }
    }

    class LocalBackend {
        constructor() {
            this.kind = 'guest';
            this.history = new global.LocalHistory('santa.guest.runs');
            // Like abandon_active_games(): anything left "active" from a closed tab is abandoned.
            this.history.all().filter(r => r.status === 'active')
                .forEach(r => this.history.update(r.game_id, { status: 'abandoned', finished_at: new Date().toISOString() }));
        }

        _err(status, code, message) { return new ApiError(message, status, code); }

        async load(size) {
            const runs = this.history.all();
            return {
                runs: runs, totalRuns: runs.length, stats: null,
                recommendation: null, theme: A().selectTheme(runs),
                rewards: null, story: null, preferences: null
            };
        }

        async recommend(size) { return A().recommend(this.history.all(), size); }

        _status(run) {
            const allow = A().RUN_ALLOWANCE[run.difficulty];
            const out = {};
            ['hint', 'preview'].forEach(t => {
                const used = t === 'hint' ? run.hints_used : run.previews_used;
                out[t] = { run_allowance: allow[t], used_this_run: used, run_remaining: Math.max(0, allow[t] - used), stored: 0 };
            });
            return out;
        }

        async start(opts) {
            const size = Number(opts.size);
            const runs = this.history.all();
            runs.filter(r => r.status === 'active').forEach(r => this.history.update(r.game_id, { status: 'abandoned', finished_at: new Date().toISOString() }));
            const difficulty = A().recommend(runs, size).next_difficulty;
            const puzzle = P().generate({ size: size, shuffleMoves: A().shuffleDepth(size, difficulty) });
            const id = this.history.nextId();
            const run = this.history.add({
                game_id: id, puzzle_id: id, size: size, difficulty: difficulty, difficulty_source: 'adaptive',
                mode: opts.mode, theme: A().selectTheme(runs).theme, status: 'active',
                move_count: null, duration_ms: null, hints_used: 0, previews_used: 0,
                started_at: new Date().toISOString(), finished_at: null,
                _initial: puzzle.board.slice(), _path: puzzle.blankPath.slice(), _t0: Date.now()
            });
            return {
                game: { game_id: id, puzzle_id: id, size: size, difficulty: difficulty, difficulty_source: 'adaptive', mode: opts.mode, theme: run.theme, par: A().parFor(size, difficulty) },
                board: puzzle.board,
                powerups: this._status(run)
            };
        }

        _active(game) {
            const run = this.history.find(game.game_id);
            if (!run) throw this._err(404, 'not_found', 'Game not found.');
            if (run.status !== 'active') throw this._err(409, 'not_active', 'This game is already ' + run.status + '.');
            return run;
        }

        async usePowerup(game, type, moves) {
            const run = this._active(game);
            const st = this._status(run)[type];
            if (st.run_remaining <= 0) throw this._err(409, 'powerup_exhausted', 'No ' + type + 's left for this run.');
            const effect = { display_seconds: A().DISPLAY_SECONDS[type] };
            if (type === 'hint') {
                if (!P().replay(run._initial, run.size, moves)) throw this._err(422, 'illegal_move', 'A move is not legal.');
                const next = P().hintMove(run._path.concat(moves), run.size);
                if (next === null) throw this._err(409, 'already_solved', 'The board is already solved.');
                effect.move = next;
            } else {
                effect.solved_board = P().createSolved(run.size);
            }
            const patch = type === 'hint' ? { hints_used: run.hints_used + 1 } : { previews_used: run.previews_used + 1 };
            const updated = this.history.update(run.game_id, patch);
            return { type: type, effect: effect, powerups: this._status(updated) };
        }

        /** Guest completion step: replay the clicks from the stored start; only a solved board completes. */
        async complete(game, moves) {
            const run = this._active(game);
            const final = P().replay(run._initial, run.size, moves);
            if (!final) throw this._err(422, 'illegal_move', 'A move is not legal.');
            if (!P().isSolved(final)) throw this._err(422, 'not_solved', 'Those moves do not solve the puzzle.');
            this.history.update(run.game_id, {
                status: 'completed', move_count: moves.length, duration_ms: Date.now() - run._t0, finished_at: new Date().toISOString()
            });
            const runs = this.history.all();
            const done = this.history.find(run.game_id);
            return {
                game_id: run.game_id, move_count: done.move_count, duration_ms: done.duration_ms,
                assisted: done.hints_used + done.previews_used > 0,
                new_gifts: [], earned_powerup: null, story: null,
                next: A().recommend(runs, run.size), theme: A().selectTheme(runs)
            };
        }

        async abandon(game) {
            this._active(game);
            this.history.update(game.game_id, { status: 'abandoned', finished_at: new Date().toISOString() });
            return { game_id: game.game_id, status: 'abandoned' };
        }

        beaconAbandon(game) {
            try { this.history.update(game.game_id, { status: 'abandoned', finished_at: new Date().toISOString() }); } catch (e) { /* ignore */ }
            return true;
        }

        async savePreferences() { return null; }
    }

    /* =============================== board view =============================== */
    class BoardView {
        constructor(frame, onTileClick) {
            this.frame = frame;
            this.root = frame.querySelector('.board');
            this.previewEl = frame.querySelector('.board-preview');
            this.overlay = frame.querySelector('.board-overlay');
            this.live = $('live-region');
            this.n = 0;
            this.tiles = new Map();
            this.root.addEventListener('click', e => {
                const t = e.target.closest('.tile');
                if (t && this.root.contains(t)) onTileClick(Number(t.dataset.index));
            });
        }

        build(board, n, imageUrl) {
            this.n = n;
            this.root.innerHTML = '';
            this.tiles.clear();
            this.root.style.setProperty('--n', n);
            this.root.dataset.size = n;
            this.root.classList.remove('is-solved');
            board.forEach(v => {
                if (v === 0) return;
                const home = v - 1;
                const b = document.createElement('button');
                b.type = 'button';
                b.className = 'tile';
                b.dataset.value = v;
                b.style.setProperty('--hx', home % n);
                b.style.setProperty('--hy', Math.floor(home / n));
                b.style.setProperty('--i', home);
                const num = document.createElement('span');
                num.className = 'tile-num';
                num.textContent = v;
                b.appendChild(num);
                this.root.appendChild(b);
                this.tiles.set(v, b);
            });
            this.setImage(imageUrl);
            this.setBoard(board, false);
        }

        setImage(url) {
            this.frame.style.setProperty('--scene', 'url("' + url + '")');
        }

        setBoard(board, playing) {
            const n = this.n;
            const movable = new Set(playing ? P().movableIndices(board, n) : []);
            const blank = board.indexOf(0);
            board.forEach((v, i) => {
                if (v === 0) return;
                const t = this.tiles.get(v);
                if (!t) return;
                const r = Math.floor(i / n), c = i % n;
                t.style.setProperty('--x', c);
                t.style.setProperty('--y', r);
                t.dataset.index = i;
                t.classList.toggle('is-home', v === i + 1);
                const canMove = movable.has(i);
                t.classList.toggle('is-movable', canMove);
                t.classList.toggle('is-adjacent', canMove && P().isAdjacent(i, blank, n));
                t.tabIndex = canMove ? 0 : -1;
                t.setAttribute('aria-label', 'Tile ' + v + ', row ' + (r + 1) + ', column ' + (c + 1) +
                    (canMove ? ' — can slide' : '') + (v === i + 1 ? ', in place' : ''));
            });
        }

        tileAt(index) {
            return Array.from(this.tiles.values()).find(x => Number(x.dataset.index) === index) || null;
        }

        bump(index) {
            const t = this.tileAt(index);
            if (!t) return;
            t.classList.remove('is-bump');
            void t.offsetWidth;
            t.classList.add('is-bump');
        }

        showHint(index, ms) {
            this.clearHint();
            const t = this.tileAt(index);
            if (!t) return;
            t.style.setProperty('--hint-ms', ms + 'ms');
            t.classList.add('is-hint');
            this.announce('Magic hint: slide tile ' + t.dataset.value + '.');
        }

        clearHint() {
            this.root.querySelectorAll('.tile.is-hint').forEach(t => t.classList.remove('is-hint'));
        }

        showPreview(ms) {
            this.previewEl.style.setProperty('--preview-ms', ms + 'ms');
            this.previewEl.hidden = false;
            this.previewEl.classList.remove('is-showing');
            void this.previewEl.offsetWidth;
            this.previewEl.classList.add('is-showing');
            this.announce('Showing the finished picture for ' + Math.round(ms / 1000) + ' seconds.');
        }

        hidePreview() {
            this.previewEl.hidden = true;
            this.previewEl.classList.remove('is-showing');
        }

        setOverlay(html) {
            if (!html) {
                this.overlay.hidden = true;
                this.overlay.innerHTML = '';
                return;
            }
            this.overlay.innerHTML = html;
            this.overlay.hidden = false;
        }

        solved() { this.root.classList.add('is-solved'); }

        announce(text) {
            if (!this.live) return;
            this.live.textContent = '';
            setTimeout(() => { this.live.textContent = text; }, 30);
        }
    }

    /* =============================== helpers =============================== */
    function celebrate() {
        if (global.Themes.prefersReducedMotion() || !global.Themes.effectsEnabled()) return;
        const layer = document.createElement('div');
        layer.className = 'confetti-layer';
        layer.setAttribute('aria-hidden', 'true');
        const shapes = ['❄', '★', '●', '■', '✦'];
        for (let i = 0; i < 90; i++) {
            const p = document.createElement('span');
            p.className = 'confetti c' + (i % 5);
            p.textContent = shapes[i % shapes.length];
            p.style.left = (Math.random() * 100).toFixed(1) + 'vw';
            p.style.setProperty('--drift', ((Math.random() - 0.5) * 30).toFixed(1) + 'vw');
            p.style.setProperty('--spin', Math.round((Math.random() - 0.5) * 1080) + 'deg');
            p.style.animationDelay = (Math.random() * 0.6).toFixed(2) + 's';
            p.style.animationDuration = (2.4 + Math.random() * 1.8).toFixed(2) + 's';
            p.style.fontSize = (10 + Math.random() * 14).toFixed(0) + 'px';
            layer.appendChild(p);
        }
        document.body.appendChild(layer);
        setTimeout(() => layer.remove(), 5200);
    }

    function toast(msg, kind) {
        const box = $('toast');
        if (!box) return;
        const t = document.createElement('div');
        t.className = 'toast' + (kind ? ' toast-' + kind : '');
        t.textContent = msg;
        box.appendChild(t);
        setTimeout(() => t.classList.add('is-leaving'), 4800);
        setTimeout(() => t.remove(), 5300);
    }

    const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const cap = s => A().label(s);

    function readLocal(key, fallback) {
        try { const v = localStorage.getItem(key); return v == null ? fallback : v; } catch (e) { return fallback; }
    }
    function writeLocal(key, v) {
        try { localStorage.setItem(key, v); } catch (e) { /* ignore */ }
    }

    /* =============================== controller =============================== */
    class SantaGame {
        constructor() {
            this.backend = CFG.user ? new ServerBackend() : new LocalBackend();
            this.audio = new global.FestiveAudio();
            this.timer = new global.GameTimer({ root: $('timer'), text: $('timer-text'), par: $('timer-par'), ring: $('timer-ring') },
                () => this._onTick());
            this.state = new global.GameState(CFG.user ? 'santa.u' + CFG.user.id : 'santa.guest');
            this.view = new BoardView($('board-frame'), i => this.requestMove(i));
            this.assist = new global.Assistance({
                state: this.state, view: this.view, audio: this.audio, backend: this.backend,
                onChange: () => this.renderAssist(),
                onError: (e, type) => this._apiError(e, 'use a ' + type)
            });
            const q = new URLSearchParams(location.search);
            this.sizeFromUrl = P().isValidSize(q.get('size'));
            this.size = this.sizeFromUrl ? Number(q.get('size')) : Number(readLocal('santa.size', P().DEFAULT_SIZE));
            if (!P().isValidSize(this.size)) this.size = P().DEFAULT_SIZE;
            this.mode = MODES[q.get('mode')] ? q.get('mode') : readLocal('santa.mode', 'candy_cane');
            if (!MODES[this.mode]) this.mode = 'candy_cane';

            this.data = { runs: [], stats: null, recommendation: null, theme: null, rewards: null, story: null };
            this.loadError = null;
            this.lastStart = null;
            this.theme = global.Themes.resolve(null);
            this._starting = false;
        }

        async init() {
            this.bindControls();
            global.Themes.setEffects(global.Themes.effectsEnabled());
            this.applyTheme(false);
            this._showIdleBoard();
            this.renderAll();

            const leftover = this.state.takeLeftover();
            await this.refresh(true);

            if (leftover) await this._handleLeftover(leftover);

            // "My stats" links to game.php#stats. The browser jumps to #stats before the
            // panels above it have loaded, so jump again once they are rendered.
            global.addEventListener('hashchange', () => this.showSection(true));
            this.showSection(true);
        }

        /** Highlight "Play" or "My stats" in the nav and scroll to the statistics when asked. */
        showSection(scroll) {
            const onStats = global.location.hash === '#stats';
            document.querySelectorAll('.site-nav a').forEach(a => {
                const href = a.getAttribute('href');
                const current = onStats ? href === 'game.php#stats' : href === 'game.php';
                if (current) a.setAttribute('aria-current', 'page');
                else a.removeAttribute('aria-current');
            });
            if (onStats && scroll) {
                const el = $('stats');
                if (el) el.scrollIntoView({ behavior: global.Themes.prefersReducedMotion() ? 'auto' : 'smooth', block: 'start' });
            }
        }

        /* ---------------- data ---------------- */
        async refresh(first) {
            try {
                const d = await this.backend.load(this.size);
                this.data = d;
                this.loadError = null;
                if (first && d.preferences && !this.sizeFromUrl && readLocal('santa.size', null) === null) {
                    this.size = Number(d.preferences.preferred_size) || this.size;
                    if (MODES[d.preferences.preferred_mode]) this.mode = d.preferences.preferred_mode;
                    $('size-select').value = String(this.size);
                    $('mode-select').value = this.mode;
                    if (d.recommendation && Number(d.recommendation.size) !== this.size) {
                        this.data.recommendation = await this.backend.recommend(this.size);
                    }
                }
                // The idle board was drawn before the data arrived: redraw it with the real next difficulty.
                if (first && !this.state.current) this._showIdleBoard();
                this.setSyncStatus(this.backend.kind === 'server' ? 'ok' : 'guest',
                    this.backend.kind === 'server'
                        ? 'Signed in as ' + CFG.user.username + ' — every move is checked and saved by the server.'
                        : 'Guest mode — progress stays in this browser. Log in to save to the database and earn gifts.');
            } catch (e) {
                this.loadError = e.message;
                this.setSyncStatus('error', e.fallback === 'visit_only'
                    ? 'The database is unavailable — you can look around, but puzzles can\'t be started or saved right now.'
                    : (e.status === 401 ? 'Your session has expired — please log in again.' : 'Could not load your data: ' + e.message));
            }
            this.applyTheme(!first);
            this.renderAll();
        }

        async _handleLeftover(c) {
            if (c.status === 'submitting') {
                // Solved before the page closed but not yet confirmed: try the completion step again.
                this.state.restoreSubmitting(c);
                this.view.build(c.board, c.size, global.Themes.sceneSvg(this.theme.id));
                toast('Your last puzzle was solved but not saved yet — sending it to the server again.', 'info');
                await this.submitCompletion();
            } else if (c.status === 'playing') {
                try { await this.backend.abandon(c.game); } catch (e) { /* the server also abandons it at the next start */ }
                toast('Your unfinished puzzle was recorded as abandoned — it doesn\'t change your difficulty.', 'info');
                await this.refresh(false);
            }
        }

        setSyncStatus(kind, text) {
            const el = $('sync-status');
            if (!el) return;
            el.dataset.kind = kind;
            el.textContent = text;
        }

        _apiError(e, doing) {
            if (e.status === 401) {
                toast('Please log in again to ' + doing + '.', 'info');
                return;
            }
            toast('Could not ' + doing + ': ' + e.message, 'info');
        }

        currentRecommendation() {
            const local = A().recommend(this.data.runs, this.size);
            const rec = this.data.recommendation;
            return rec && Number(rec.size) === this.size ? rec : local;
        }

        /* ---------------- theme ---------------- */
        applyTheme(announce) {
            const res = global.Themes.resolve(this.data.theme);
            const changed = this.theme && this.theme.id !== res.id;
            this.theme = res;
            global.Themes.apply(res.id);
            if (this.view.n) this.view.setImage(global.Themes.sceneSvg(res.id));
            const label = $('theme-label');
            if (label) {
                const t = global.Themes.THEMES[res.id];
                label.textContent = t.icon + ' ' + t.label + ' — ' + res.reason;
            }
            if (changed && announce) toast('Theme changed to ' + global.Themes.THEMES[res.id].label + ': ' + res.reason + '.', 'info');
        }

        /* ---------------- controls ---------------- */
        bindControls() {
            $('btn-start').addEventListener('click', () => this.startPuzzle());
            $('btn-abandon').addEventListener('click', () => this.abandon(true));

            const sizeSel = $('size-select');
            sizeSel.value = String(this.size);
            sizeSel.addEventListener('change', async () => {
                const v = Number(sizeSel.value);
                if (this.state.isPlaying()) {
                    if (!confirm('Changing the board abandons this puzzle. It will be saved as abandoned and won\'t change your difficulty. Continue?')) {
                        sizeSel.value = String(this.size);
                        return;
                    }
                    await this.abandon(false);
                }
                this.size = v;
                writeLocal('santa.size', String(v));
                this._showIdleBoard();
                this.renderAll();
                this._savePrefs();
                if (this.backend.kind === 'server') {
                    try { this.data.recommendation = await this.backend.recommend(v); } catch (e) { this.data.recommendation = null; }
                    this.renderAll();
                }
            });

            const modeSel = $('mode-select');
            modeSel.value = this.mode;
            modeSel.addEventListener('change', () => {
                this.mode = modeSel.value;
                writeLocal('santa.mode', this.mode);
                // Modes are visual: picking one switches the page and puzzle picture to its look.
                global.Themes.setPreference(this.mode);
                $('theme-select').value = this.mode;
                this.applyTheme(false);
                this._savePrefs();
            });

            $('btn-hint').addEventListener('click', () => this.assist.useHint());
            $('btn-preview').addEventListener('click', () => this.assist.usePreview());

            $('btn-music').addEventListener('click', () => {
                const on = this.audio.toggleMusic();
                if (on) this.audio.setIntensity(this.state.isPlaying() ? this._intensity() : 0.1);
                this._savePrefs();
            });
            $('btn-sfx').addEventListener('click', () => {
                this.audio.ensureContext();
                this.audio.setSfx(!this.audio.sfxOn);
            });
            this.audio.onChange(() => this.renderAudio());
            $('btn-effects').addEventListener('click', () => {
                global.Themes.setEffects(!global.Themes.effectsEnabled());
                this.renderAudio();
            });

            const nums = $('toggle-numbers');
            nums.checked = readLocal('santa.numbers', 'on') !== 'off';
            $('board-frame').classList.toggle('hide-numbers', !nums.checked);
            nums.addEventListener('change', () => {
                $('board-frame').classList.toggle('hide-numbers', !nums.checked);
                writeLocal('santa.numbers', nums.checked ? 'on' : 'off');
            });

            const themeSel = $('theme-select');
            themeSel.value = global.Themes.getPreference();
            themeSel.addEventListener('change', () => {
                global.Themes.setPreference(themeSel.value);
                if (MODES[themeSel.value]) {
                    // Picking a mode's look in the Theme list selects that mode too.
                    this.mode = themeSel.value;
                    modeSel.value = this.mode;
                    writeLocal('santa.mode', this.mode);
                }
                this.applyTheme(false);
                this._savePrefs();
            });

            // Retry button inside the board overlay
            $('board-frame').addEventListener('click', e => {
                if (e.target.closest('[data-action="retry-save"]')) this.submitCompletion();
            });

            document.addEventListener('keydown', e => {
                if (!this.state.isPlaying()) return;
                const tag = (e.target && e.target.tagName) || '';
                if (/INPUT|SELECT|TEXTAREA/.test(tag) || (e.target && e.target.isContentEditable)) return;
                if (document.querySelector('dialog[open]')) return;
                const dir = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' }[e.key];
                if (dir) {
                    e.preventDefault();
                    const idx = P().indexForDirection(this.state.board, this.state.size, dir);
                    if (idx >= 0) this.requestMove(idx);
                    else this.audio.sfx('invalid');
                } else if (e.key === 'h' || e.key === 'H') {
                    this.assist.useHint();
                }
            });

            // Leaving mid-puzzle is an abandonment, never a completion.
            global.addEventListener('pagehide', () => {
                if (this.state.isPlaying()) {
                    this.backend.beaconAbandon(this.state.current.game);
                    this.state.abandon();
                }
                // a solved-but-unconfirmed run stays stored and is retried on the next visit
            });

            const dlg = $('victory-dialog');
            $('victory-next').addEventListener('click', () => { dlg.close(); this.startPuzzle(); });
            $('victory-close').addEventListener('click', () => dlg.close());
        }

        _savePrefs() {
            if (this.backend.kind !== 'server') return;
            const night = ['midnight', 'aurora'].indexOf(this.theme.id) !== -1;
            this.backend.savePreferences({
                color_scheme: night ? 'night' : 'day',
                sound_enabled: !!this.audio.musicOn,
                preferred_size: this.size,
                preferred_mode: this.mode
            }).catch(() => { /* preferences are a convenience; ignore failures */ });
        }

        /* ---------------- run lifecycle ---------------- */
        _showIdleBoard() {
            const rec = this.currentRecommendation();
            this.view.build(P().createSolved(this.size), this.size, global.Themes.sceneSvg(this.theme.id));
            this.view.setOverlay('<div class="overlay-card"><div class="overlay-icon" aria-hidden="true">🎅</div><p><b>' + this.size + '×' + this.size +
                ' · ' + cap(rec.next_difficulty) + ' puzzle ready</b></p><p class="small">This is the picture you\'ll rebuild. Press <b>Start puzzle</b> to shuffle it.</p></div>');
            this.timer.reset();
        }

        async startPuzzle() {
            if (this._starting) return;
            this.audio.ensureContext();
            if (this.state.isSubmitting()) {
                await this.submitCompletion();
                if (this.state.isSubmitting()) {
                    toast('Your solved puzzle still needs saving — try again when the server is back.', 'info');
                    return;
                }
            }
            if (this.state.isPlaying()) {
                if (!confirm('Start a new puzzle? This one will be saved as abandoned and won\'t change your difficulty.')) return;
                await this.abandon(false);
            }
            const predicted = this.currentRecommendation().next_difficulty;
            this._starting = true;
            $('btn-start').disabled = true;
            let data;
            try {
                data = await this.backend.start({ size: this.size, mode: this.mode });
            } catch (e) {
                this._starting = false;
                $('btn-start').disabled = false;
                this._apiError(e, 'start a puzzle');
                if (e.fallback === 'visit_only') this.setSyncStatus('error', 'The database is unavailable, so a puzzle can\'t be started right now. Nothing was saved.');
                return;
            }
            this._starting = false;
            $('btn-start').disabled = false;
            this.lastStart = { predicted: predicted, generated: data.game.difficulty, size: data.game.size };

            this.state.startRun(data.game, data.board);
            this.assist.setStatus(data.powerups);
            this.assist.clearEffects();
            this.view.build(data.board, data.game.size, global.Themes.sceneSvg(this.theme.id));
            this.view.setBoard(data.board, true);
            this.view.setOverlay(null);
            this.timer.start(data.game.par.seconds * 1000);
            this.audio.setIntensity(0.1);
            this.audio.sfx('start');
            this.view.announce('New ' + data.game.size + ' by ' + data.game.size + ' ' + data.game.difficulty +
                ' puzzle. Click tiles in the gap\'s row or column, or use the arrow keys.');

            // the new run is "active"; keep the history list in step without a full reload
            this.data.runs = this.data.runs.map(r => r.status === 'active' ? Object.assign({}, r, { status: 'abandoned' }) : r)
                .concat([Object.assign({ status: 'active', move_count: null, duration_ms: null, hints_used: 0, previews_used: 0, started_at: new Date().toISOString() }, data.game)]);
            this.renderAll();
            const first = this.view.root.querySelector('.tile.is-movable');
            if (first && document.activeElement === $('btn-start')) first.focus({ preventScroll: true });
        }

        requestMove(index) {
            if (!this.state.isPlaying()) return;
            const res = this.state.applyMove(index);
            if (!res.ok) {
                this.view.bump(index);
                this.audio.sfx('invalid');
                return;
            }
            this.audio.sfx('slide');
            this.assist.onMove();
            this.view.setBoard(this.state.board, !res.solved);
            this.renderHud();
            if (res.solved) this.submitCompletion();
        }

        /**
         * The board looks solved: ask the completion step to accept the run.
         * Only an accepted completion counts; until then nothing has changed.
         */
        async submitCompletion() {
            const c = this.state.current;
            if (!c || c.status !== 'submitting' || this._submitting) return;
            this._submitting = true;
            this.timer.stop();
            this.assist.clearEffects();
            this.view.setOverlay('<div class="overlay-card"><div class="overlay-icon" aria-hidden="true">📮</div><p><b>Checking your solution…</b></p><p class="small">' +
                (this.backend.kind === 'server' ? 'The server is replaying your ' + c.moves.length + ' moves.' : 'Replaying your ' + c.moves.length + ' moves.') + '</p></div>');
            this.renderAll();
            let result;
            try {
                result = await this.backend.complete(c.game, c.moves);
            } catch (e) {
                this._submitting = false;
                if (e.retryable) {
                    this.view.setOverlay('<div class="overlay-card"><div class="overlay-icon" aria-hidden="true">📡</div><p><b>Solved — but not saved yet</b></p><p class="small">' +
                        esc(e.message) + ' It doesn\'t count until the server confirms it.</p><button type="button" class="btn btn-primary btn-sm" data-action="retry-save">Try again</button></div>');
                    this.renderAll();
                    return;
                }
                this.state.completionRejected();
                this.view.setOverlay('<div class="overlay-card"><div class="overlay-icon" aria-hidden="true">⚠️</div><p><b>Not accepted</b></p><p class="small">' +
                    esc(e.message) + '</p></div>');
                await this.refresh(false);
                return;
            }
            this._submitting = false;
            const finished = this.state.completionAccepted();
            await this.onCompleted(finished, result);
        }

        /** The completion step accepted the run. */
        async onCompleted(finished, result) {
            this.view.solved();
            this.audio.setIntensity(1);
            this.audio.sfx('win');
            celebrate();
            this.view.setOverlay('<div class="overlay-card overlay-win"><div class="overlay-icon" aria-hidden="true">🎉</div><p><b>Solved!</b></p><p class="small">Press <b>Next puzzle</b> when you\'re ready.</p></div>');
            const before = { theme: this.theme.id };
            await this.refresh(false);
            if (result.new_gifts && result.new_gifts.length) setTimeout(() => this.audio.sfx('gift'), 1500);
            this.showVictory(finished, result);
            if (before.theme !== this.theme.id) { /* toast already shown by applyTheme */ }
            setTimeout(() => this.audio.setIntensity(0.1), 4000);
        }

        async abandon(ask) {
            if (!this.state.isPlaying()) return;
            if (ask && !confirm('Give up on this puzzle? It will be saved as abandoned and will NOT change your difficulty.')) return;
            const before = this.currentRecommendation().next_difficulty;
            const board = this.state.board.slice();
            const c = this.state.abandon();
            this.timer.stop();
            this.assist.clearEffects();
            this.assist.setStatus(null);
            this.audio.setIntensity(0.1);
            this.view.setBoard(board, false);
            try {
                await this.backend.abandon(c.game);
            } catch (e) {
                if (e.code !== 'not_active') this._apiError(e, 'save the abandoned puzzle (the server will mark it abandoned when you start the next one)');
            }
            await this.refresh(false);
            const after = this.currentRecommendation().next_difficulty;
            this.view.setOverlay('<div class="overlay-card"><div class="overlay-icon" aria-hidden="true">🧦</div><p><b>Puzzle abandoned</b></p><p class="small">Saved for your statistics, but not an adaptation input. Next ' +
                this.size + '×' + this.size + ' puzzle: <b>' + cap(after) + '</b>' + (before === after ? ' (unchanged)' : '') + '.</p></div>');
            toast('Abandoned run saved — next difficulty ' + (before === after ? 'unchanged at ' : 'now ') + cap(after) + '.', 'info');
        }

        _intensity() {
            const s = this.state.snapshot();
            if (!s) return 0.1;
            return Math.max(0, Math.min(1, 0.12 + 0.5 * Math.min(1.2, this.timer.ratio()) + 0.35 * s.progress));
        }

        _onTick() {
            if (this.state.isPlaying()) this.audio.setIntensity(this._intensity());
        }

        /* ---------------- rendering ---------------- */
        renderAll() {
            this.renderHud();
            this.renderAssist();
            this.renderAudio();
            this.renderPanels();
        }

        renderHud() {
            const s = this.state.snapshot();
            const active = !!s;
            const playing = this.state.isPlaying();
            $('hud-moves').textContent = active ? s.moveCount : '0';
            const pct = active ? Math.round(s.progress * 100) : 0;
            $('hud-progress').textContent = pct + '%';
            $('hud-progress-bar').style.width = pct + '%';
            $('hud-difficulty').textContent = cap(active ? s.game.difficulty : this.currentRecommendation().next_difficulty);
            $('hud-board').textContent = (active ? s.size : this.size) + '×' + (active ? s.size : this.size);
            const start = $('btn-start');
            start.textContent = playing ? '🔄 New puzzle' : this.data.runs.length ? '🎁 Next puzzle' : '▶ Start puzzle';
            $('btn-abandon').disabled = !playing;
            document.body.classList.toggle('is-playing', playing);
        }

        renderAssist() {
            this.assist.render({ hint: $('btn-hint'), preview: $('btn-preview'), stored: $('stored-magic') });
        }

        renderAudio() {
            const m = $('btn-music');
            m.setAttribute('aria-pressed', String(this.audio.musicOn));
            m.querySelector('.label').textContent = this.audio.musicOn ? 'Stop music' : 'Play music';
            const s = $('btn-sfx');
            s.setAttribute('aria-pressed', String(this.audio.sfxOn));
            s.querySelector('.label').textContent = this.audio.sfxOn ? 'Sounds on' : 'Sounds off';
            const fx = $('btn-effects');
            const on = global.Themes.effectsEnabled();
            fx.setAttribute('aria-pressed', String(on));
            fx.querySelector('.label').textContent = on ? 'Effects on' : 'Effects off';
        }

        renderPanels() {
            const guest = this.backend.kind === 'guest';
            const rec = this.data.recommendation && Number(this.data.recommendation.size) === this.size ? this.data.recommendation : null;
            global.Analytics.renderAdaptation($('adaptation-panel'), {
                size: this.size, runs: this.data.runs, server: rec,
                playing: !!this.state.current, lastStart: this.lastStart, guest: guest
            });
            global.Analytics.renderDashboard($('analytics-panel'), this.data.runs, this.data.stats, this.size);
            global.Themes.renderStory($('story-panel'), this.data.story, { guest: guest, error: this.loadError });
            global.Assistance.renderGifts($('gift-shelf'), this.data.rewards, { guest: guest, error: this.loadError });
        }

        showVictory(finished, result) {
            const dlg = $('victory-dialog');
            const fmt = global.GameTimer.format;
            const game = finished.game;
            const run = {
                size: game.size, difficulty: game.difficulty, move_count: result.move_count, duration_ms: result.duration_ms,
                hints_used: finished.hintsUsed, previews_used: finished.previewsUsed
            };
            const rt = A().rateRun(run);
            const next = result.next || A().recommend(this.data.runs, game.size);
            const catalog = (this.data.rewards && this.data.rewards.catalog) || [];

            let html = '<div class="victory-stats">' +
                '<div><span class="k">Time</span><span class="v">' + fmt(result.duration_ms) + '</span><span class="s">par ' + fmt(rt.par.seconds * 1000) + (this.backend.kind === 'server' ? ' · timed by the server' : '') + '</span></div>' +
                '<div><span class="k">Moves</span><span class="v">' + result.move_count + '</span><span class="s">par ' + rt.par.moves + '</span></div>' +
                '<div><span class="k">Rating</span><span class="v">' + (rt.rating > 0 ? '+1' : rt.rating < 0 ? '−1' : '0') + '</span><span class="s">' + esc(rt.reason) + '</span></div>' +
                '<div><span class="k">Next ' + game.size + '×' + game.size + '</span><span class="v">' + cap(next.next_difficulty) + '</span><span class="s">this one was ' + cap(game.difficulty) + '</span></div>' +
                '</div>';

            if ((result.new_gifts && result.new_gifts.length) || result.earned_powerup) {
                html += '<div class="victory-gifts"><h4>🎁 Gifts unwrapped</h4><ul>';
                (result.new_gifts || []).forEach(code => {
                    const g = catalog.find(x => x.code === code) || { name: code, description: '' };
                    html += '<li class="gift-new"><span class="gift-icon">' + (global.Assistance.GIFT_ICONS[code] || '🎁') + '</span><span><b>' + esc(g.name) +
                        '</b><br><span class="small">' + esc(g.description) + '</span></span></li>';
                });
                if (result.earned_powerup) {
                    html += '<li class="gift-new"><span class="gift-icon">' + (result.earned_powerup === 'hint' ? '🪄' : '🖼️') + '</span><span><b>Holiday magic: +1 stored ' +
                        esc(result.earned_powerup) + '</b><br><span class="small">for solving with no help — it carries over to later puzzles</span></span></li>';
                }
                html += '</ul></div>';
            }
            if (result.story && result.story.unlocked_now && this.data.story) {
                const ch = (this.data.story.chapters || []).find(c => c.chapter === result.story.progress.unlocked);
                if (ch && ch.unlocked) {
                    html += '<div class="victory-story"><h4>📖 ' + (result.story.progress.finished ? 'Story complete!' : 'New chapter ' + ch.chapter + ': ' + esc(ch.title)) +
                        '</h4><p>' + esc(ch.body) + '</p></div>';
                }
            } else if (this.backend.kind === 'guest') {
                html += '<p class="small muted" style="margin-top:1rem">Log in to keep this result, earn gifts and unlock story chapters.</p>';
            }
            $('victory-body').innerHTML = html;
            $('victory-next').textContent = 'Next puzzle (' + cap(next.next_difficulty) + ') →';
            if (typeof dlg.showModal === 'function') dlg.showModal(); else dlg.setAttribute('open', '');
        }
    }

    /* =============================== homepage =============================== */
    async function initHome() {
        const backend = CFG.user ? new ServerBackend() : new LocalBackend();
        const guest = backend.kind === 'guest';
        const size = Number(readLocal('santa.size', P().DEFAULT_SIZE)) || P().DEFAULT_SIZE;
        const render = (d, err) => {
            const theme = global.Themes.resolve(d ? d.theme : null);
            global.Themes.apply(theme.id);
            const t = global.Themes.THEMES[theme.id];
            const tl = $('home-theme');
            if (tl) tl.textContent = t.icon + ' ' + t.label + ' — ' + theme.reason;
            const hero = $('home-hero-art');
            if (hero) hero.style.backgroundImage = 'url("' + global.Themes.sceneSvg(theme.id) + '")';
            const runs = d ? d.runs : [];
            global.Analytics.renderSummary($('home-stats'), runs, d && d.stats, size);
            global.Themes.renderStory($('home-story'), d && d.story, { guest: guest, error: err });
            global.Assistance.renderGifts($('home-gifts'), d && d.rewards, { guest: guest, error: err });
            const rec = (d && d.recommendation) || A().recommend(runs, size);
            const nx = $('home-next');
            if (nx) nx.textContent = err ? 'Your data could not be loaded: ' + err
                : 'Your next ' + size + '×' + size + ' puzzle: ' + cap(rec.next_difficulty) + (guest ? ' (guest — log in to save progress)' : '');
        };
        render(null, null);
        global.Themes.startSnow(28);
        try {
            render(await backend.load(size), null);
        } catch (e) {
            render(null, e.message);
        }
    }

    document.addEventListener('DOMContentLoaded', () => {
        if ($('game-root')) {
            const game = new SantaGame();
            global.santaGame = game; // handy for demos in the browser console
            game.init();
        } else if ($('home-root')) {
            initHome();
        }
    });

    global.SantaApi = Api;
    global.SantaApiError = ApiError;
})(window);
