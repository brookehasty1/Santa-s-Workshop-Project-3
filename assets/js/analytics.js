/*
 * analytics.js — Player statistics and analytics display.
 *
 * Works on game records in the shape returned by api/get_games.php
 * (game_id, size, difficulty, status, move_count, duration_ms, hints_used,
 * previews_used, mode, started_at, finished_at …) and the grouped statistics
 * from api/get_player_stats.php. Guests get the same views from local records.
 *
 * Renders: stat tiles, a difficulty-progression chart and a rating chart for
 * the selected board size, grouped statistics, recent sessions, and the
 * adaptation panel that predicts the next puzzle before it is started.
 */
(function (global) {
    'use strict';

    const A = () => global.Adaptive;
    const fmtTime = ms => (ms == null || isNaN(ms) ? '–' : global.GameTimer.format(Number(ms)));
    const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const cap = s => A().label(s);
    const signed = v => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v);
    const LEVEL = { easy: 1, medium: 2, hard: 3 };

    function mean(xs) {
        return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
    }

    function shortDate(v) {
        if (!v) return '';
        // server: "2026-12-14 10:21:03.123" (UTC); guests: ISO
        const d = new Date(String(v).indexOf('T') === -1 ? String(v).replace(' ', 'T') + 'Z' : v);
        if (isNaN(d)) return String(v);
        return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) + ' ' +
            d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
    }

    /** Same grouping as get_player_stats.php, for guests. */
    function localStats(runs) {
        const totals = { active: 0, completed: 0, abandoned: 0 };
        runs.forEach(r => { if (totals[r.status] != null) totals[r.status]++; });
        const map = new Map();
        runs.filter(r => r.status === 'completed').forEach(r => {
            const assisted = (r.hints_used || 0) + (r.previews_used || 0) > 0 ? 1 : 0;
            const k = r.size + '|' + r.difficulty + '|' + assisted;
            if (!map.has(k)) map.set(k, { size: r.size, difficulty: r.difficulty, assisted: assisted, runs: [] });
            map.get(k).runs.push(r);
        });
        const groups = Array.from(map.values()).map(g => ({
            size: g.size, difficulty: g.difficulty, assisted: g.assisted,
            sample_size: g.runs.length,
            avg_duration_ms: Math.round(mean(g.runs.map(r => Number(r.duration_ms)))),
            best_duration_ms: Math.min.apply(null, g.runs.map(r => Number(r.duration_ms))),
            avg_moves: Math.round(mean(g.runs.map(r => Number(r.move_count))) * 10) / 10,
            best_moves: Math.min.apply(null, g.runs.map(r => Number(r.move_count)))
        })).sort((a, b) => a.size - b.size || LEVEL[a.difficulty] - LEVEL[b.difficulty] || a.assisted - b.assisted);
        return { totals: totals, groups: groups };
    }

    function tile(label, value, sub) {
        return '<div class="stat-tile"><div class="stat-label">' + esc(label) + '</div><div class="stat-value">' + esc(value) +
            '</div>' + (sub ? '<div class="stat-sub">' + esc(sub) + '</div>' : '') + '</div>';
    }

    function summaryNumbers(runs, stats) {
        const totals = (stats && stats.totals) || localStats(runs).totals;
        const completed = runs.filter(r => r.status === 'completed');
        let streak = 0;
        const byNew = runs.slice().sort((a, b) => String(b.started_at).localeCompare(String(a.started_at)) || b.game_id - a.game_id);
        for (const r of byNew) { if (r.status === 'completed') streak++; else if (r.status === 'abandoned') break; }
        const all = totals.completed + totals.abandoned;
        return {
            totals: totals,
            all: all,
            rate: all ? totals.completed / all : null,
            avgMoves: mean(completed.map(r => Number(r.move_count))),
            avgTime: mean(completed.map(r => Number(r.duration_ms))),
            help: runs.reduce((a, r) => a + (r.hints_used || 0) + (r.previews_used || 0), 0),
            streak: streak
        };
    }

    /** Homepage tiles. */
    function renderSummary(el, runs, stats, size) {
        if (!el) return;
        const s = summaryNumbers(runs, stats);
        const rec = A().recommend(runs, size || 4);
        el.innerHTML =
            tile('Next ' + rec.size + '×' + rec.size + ' puzzle', cap(rec.next_difficulty), rec.inputs.length + ' recent solve' + (rec.inputs.length === 1 ? '' : 's') + ' counted') +
            tile('Puzzles solved', s.totals.completed, s.totals.abandoned + ' abandoned') +
            tile('Win streak', s.streak, 'solved in a row') +
            tile('Avg. solve time', s.avgTime != null ? fmtTime(s.avgTime) : '–', s.avgMoves != null ? Math.round(s.avgMoves) + ' moves avg.' : 'no solves yet');
    }

    /* ------------------------------- charts ------------------------------- */
    function bindHover(wrap) {
        const svg = wrap.querySelector('svg');
        if (!svg) return;
        let tip = wrap.querySelector('.chart-tip');
        if (!tip) {
            tip = document.createElement('div');
            tip.className = 'chart-tip';
            tip.setAttribute('role', 'status');
            wrap.appendChild(tip);
        }
        svg.querySelectorAll('[data-tip]').forEach(node => {
            const show = () => {
                tip.textContent = node.getAttribute('data-tip');
                const box = wrap.getBoundingClientRect();
                const r = node.getBoundingClientRect();
                tip.style.left = Math.min(box.width - 10, Math.max(10, r.left - box.left + r.width / 2)) + 'px';
                tip.style.top = (r.top - box.top - 8) + 'px';
                tip.classList.add('is-visible');
                svg.querySelectorAll('g.pt.is-hot').forEach(x => x.classList.remove('is-hot'));
                const g = node.closest('g.pt');
                if (g) g.classList.add('is-hot');
            };
            const hide = () => {
                tip.classList.remove('is-visible');
                svg.querySelectorAll('g.pt.is-hot').forEach(x => x.classList.remove('is-hot'));
            };
            node.addEventListener('mouseenter', show);
            node.addEventListener('focus', show);
            node.addEventListener('mouseleave', hide);
            node.addEventListener('blur', hide);
        });
    }

    function runTip(r) {
        const rt = A().rateRun(r);
        return r.size + '×' + r.size + ' ' + cap(r.difficulty) + ' · ' + r.move_count + ' moves (par ' + rt.par.moves + ') · ' +
            fmtTime(r.duration_ms) + ' (par ' + fmtTime(rt.par.seconds * 1000) + ') · rating ' + signed(rt.rating);
    }

    /** Difficulty level of each completed run at one size, oldest → newest (step line). */
    function difficultyChart(wrap, runs, size) {
        const list = A().completedRuns(runs, size).reverse().slice(-20);
        const W = 520, H = 180, L = 64, R = 16, T = 14, B = 24;
        if (!list.length) {
            wrap.innerHTML = '<p class="muted small chart-empty">Finish a ' + size + '×' + size + ' puzzle to start your progression line.</p>';
            return;
        }
        const xMax = Math.max(1, list.length - 1);
        const sx = i => list.length === 1 ? (L + W - R) / 2 : L + (i / xMax) * (W - L - R);
        const sy = lvl => T + (1 - (lvl - 1) / 2) * (H - T - B);
        let grid = '';
        ['easy', 'medium', 'hard'].forEach(d => {
            grid += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + sy(LEVEL[d]) + '" y2="' + sy(LEVEL[d]) + '" class="grid"/>' +
                '<text x="' + (L - 8) + '" y="' + (sy(LEVEL[d]) + 4) + '" class="axis" text-anchor="end">' + cap(d) + '</text>';
        });
        let path = '';
        list.forEach((r, i) => {
            const x = sx(i).toFixed(1), y = sy(LEVEL[r.difficulty]).toFixed(1);
            path += i === 0 ? 'M' + x + ' ' + y : 'H' + x + 'V' + y;
        });
        const dots = list.map((r, i) =>
            '<g class="pt"><circle class="dot" cx="' + sx(i).toFixed(1) + '" cy="' + sy(LEVEL[r.difficulty]).toFixed(1) + '" r="4"/>' +
            '<circle class="hit" cx="' + sx(i).toFixed(1) + '" cy="' + sy(LEVEL[r.difficulty]).toFixed(1) + '" r="12" tabindex="0" data-tip="' + esc('Solve ' + (i + 1) + ' · ' + runTip(r)) + '"/></g>').join('');
        const xl = '<text class="axis" x="' + L + '" y="' + (H - 6) + '">first</text><text class="axis" x="' + (W - R) + '" y="' + (H - 6) + '" text-anchor="end">latest</text>';
        wrap.innerHTML = '<svg viewBox="0 0 ' + W + ' ' + H + '" class="chart chart-line" role="img" aria-label="Difficulty of each completed ' + size + ' by ' + size + ' puzzle">' +
            grid + '<path d="' + path + '" class="line"/>' + dots + xl + '</svg>';
        bindHover(wrap);
    }

    /** Rating (−1/0/+1) of each completed run at one size. */
    function ratingChart(wrap, runs, size) {
        const list = A().completedRuns(runs, size).reverse().slice(-20);
        const W = 520, H = 180, L = 40, R = 16, T = 14, B = 24;
        if (!list.length) {
            wrap.innerHTML = '<p class="muted small chart-empty">Ratings appear after your first ' + size + '×' + size + ' solve.</p>';
            return;
        }
        const sy = v => T + (1 - (v + 1) / 2) * (H - T - B);
        const slot = (W - L - R) / Math.max(list.length, 6);
        const bw = Math.max(6, Math.min(28, slot - 4));
        let grid = '';
        [1, 0, -1].forEach(v => {
            grid += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + sy(v) + '" y2="' + sy(v) + '" class="' + (v === 0 ? 'zero' : 'grid') + '"/>' +
                '<text x="' + (L - 8) + '" y="' + (sy(v) + 4) + '" class="axis" text-anchor="end">' + signed(v) + '</text>';
        });
        const bars = list.map((r, i) => {
            const rt = A().rateRun(r).rating;
            const x = L + i * slot + (slot - bw) / 2;
            const y0 = sy(0);
            const mark = rt === 0
                ? '<rect class="bar bar-zero" x="' + x.toFixed(1) + '" y="' + (y0 - 2) + '" width="' + bw.toFixed(1) + '" height="4" rx="2"/>'
                : '<rect class="bar ' + (rt > 0 ? 'bar-up' : 'bar-down') + '" x="' + x.toFixed(1) + '" y="' + Math.min(y0, sy(rt)).toFixed(1) +
                  '" width="' + bw.toFixed(1) + '" height="' + Math.abs(sy(rt) - y0).toFixed(1) + '" rx="4"/>';
            return '<g class="pt">' + mark + '<rect class="hit" x="' + (L + i * slot).toFixed(1) + '" y="' + T + '" width="' + slot.toFixed(1) +
                '" height="' + (H - T - B) + '" tabindex="0" data-tip="' + esc(runTip(r) + ' — ' + A().rateRun(r).reason) + '"/></g>';
        }).join('');
        wrap.innerHTML = '<svg viewBox="0 0 ' + W + ' ' + H + '" class="chart chart-bars" role="img" aria-label="Rating of each completed ' + size + ' by ' + size + ' puzzle">' + grid + bars + '</svg>';
        bindHover(wrap);
    }

    /* ------------------------------- dashboard ------------------------------- */
    function renderDashboard(el, runs, stats, size) {
        if (!el) return;
        const s = summaryNumbers(runs, stats);
        const groups = (stats && stats.groups) || localStats(runs).groups;
        const recent = runs.slice().sort((a, b) => String(b.started_at).localeCompare(String(a.started_at)) || b.game_id - a.game_id).slice(0, 12);

        el.innerHTML =
            '<div class="stat-grid">' +
                tile('Sessions', s.all + s.totals.active, s.totals.completed + ' completed · ' + s.totals.abandoned + ' abandoned') +
                tile('Completion rate', s.rate != null ? Math.round(s.rate * 100) + '%' : '–', 'win streak ' + s.streak) +
                tile('Avg. moves', s.avgMoves != null ? Math.round(s.avgMoves) : '–', 'completed puzzles') +
                tile('Avg. time', s.avgTime != null ? fmtTime(s.avgTime) : '–', 'database-timed') +
                tile('Help used', s.help, 'hints + previews') +
            '</div>' +
            '<div class="chart-row">' +
                '<figure class="chart-card"><figcaption>Difficulty on ' + size + '×' + size + ' <span class="muted small">(each completed puzzle)</span></figcaption><div class="chart-wrap" data-chart="difficulty"></div></figure>' +
                '<figure class="chart-card"><figcaption>Rating of each ' + size + '×' + size + ' solve <span class="muted small">(+1 / 0 / −1, as the rule sees it)</span></figcaption><div class="chart-wrap" data-chart="rating"></div></figure>' +
            '</div>' +
            '<div class="table-row">' +
                '<div class="table-card"><h4>Completed puzzles by board, difficulty and help</h4>' +
                (groups.length ? '<div class="table-scroll"><table class="data-table"><thead><tr><th>Board</th><th>Difficulty</th><th>Help</th><th>Runs</th><th>Avg. time</th><th>Best time</th><th>Avg. moves</th><th>Best moves</th></tr></thead><tbody>' +
                groups.map(g => '<tr><td>' + g.size + '×' + g.size + '</td><td>' + cap(g.difficulty) + '</td><td>' + (Number(g.assisted) ? 'used' : 'none') + '</td><td>' + g.sample_size +
                    '</td><td>' + fmtTime(g.avg_duration_ms) + '</td><td>' + fmtTime(g.best_duration_ms) + '</td><td>' + g.avg_moves + '</td><td>' + g.best_moves + '</td></tr>').join('') +
                '</tbody></table></div>' : '<p class="muted small">No completed puzzles yet.</p>') + '</div>' +
                '<div class="table-card"><h4>Recent sessions</h4>' +
                (recent.length ? '<div class="table-scroll"><table class="data-table"><thead><tr><th>Started</th><th>Status</th><th>Board</th><th>Difficulty</th><th>Moves</th><th>Time</th><th>Help</th><th>Rating</th></tr></thead><tbody>' +
                recent.map(r => {
                    const done = r.status === 'completed';
                    const pill = done ? '<span class="pill pill-good">✔ solved</span>'
                        : r.status === 'active' ? '<span class="pill pill-muted">… playing</span>' : '<span class="pill pill-muted">✖ abandoned</span>';
                    return '<tr class="' + (done ? '' : 'is-abandoned') + '"><td>' + esc(shortDate(r.started_at)) + '</td><td>' + pill + '</td><td>' + r.size + '×' + r.size +
                        '</td><td>' + cap(r.difficulty) + '</td><td>' + (r.move_count != null ? r.move_count : '–') + '</td><td>' + (r.duration_ms != null ? fmtTime(r.duration_ms) : '–') +
                        '</td><td>' + ((r.hints_used || 0) + (r.previews_used || 0)) + '</td><td>' + (done ? signed(A().rateRun(r).rating) : '—') + '</td></tr>';
                }).join('') +
                '</tbody></table></div>' : '<p class="muted small">No sessions yet.</p>') + '</div>' +
            '</div>';

        difficultyChart(el.querySelector('[data-chart="difficulty"]'), runs, size);
        ratingChart(el.querySelector('[data-chart="rating"]'), runs, size);
    }

    /* ------------------------------- adaptation panel ------------------------------- */
    /**
     * @param el
     * @param o {
     *   size, runs,
     *   server:  recommendation from get_difficulty.php (null for guests / offline),
     *   playing: true while a puzzle is in progress,
     *   lastStart: {predicted, generated, size} for the most recent start,
     *   guest: bool
     * }
     */
    function renderAdaptation(el, o) {
        if (!el) return;
        const size = o.size;
        const local = A().recommend(o.runs, size);
        const rec = o.server || local;
        const abandoned = o.runs.filter(r => r.status === 'abandoned');
        const abandonedHere = abandoned.filter(r => Number(r.size) === Number(size));
        const par = A().parFor(size, rec.next_difficulty);
        const allow = A().RUN_ALLOWANCE[rec.next_difficulty];

        // working
        let calc;
        if (!rec.inputs.length) {
            calc = 'No completed ' + size + '×' + size + ' puzzles yet → start at <b>Easy</b>.';
        } else if (rec.inputs.length < A().WINDOW) {
            calc = 'Only ' + rec.inputs.length + ' completed ' + size + '×' + size + ' puzzle' + (rec.inputs.length === 1 ? '' : 's') +
                ' (the rule needs 3) → stay at the latest difficulty, <b>' + cap(rec.current_difficulty) + '</b>.';
        } else {
            const sum = rec.inputs.map(i => signed(i.rating)).join(' ');
            const move = rec.score >= 2 ? 'sum ≥ +2 → one level up' : rec.score <= -2 ? 'sum ≤ −2 → one level down' : 'between −1 and +1 → stay';
            calc = 'Ratings ' + sum + ' = <b>' + signed(rec.score || 0) + (rec.score === 0 ? '0' : '') + '</b>; ' + move +
                ' from <b>' + cap(rec.current_difficulty) + '</b> → <b>' + cap(rec.next_difficulty) + '</b>.';
        }

        const rows = rec.inputs.map(i => {
            const rt = A().rateRun({ size: size, difficulty: i.difficulty, move_count: i.move_count, duration_ms: i.duration_ms, hints_used: i.assisted ? 1 : 0 });
            return '<tr><td>#' + esc(i.game_id) + '</td><td>' + cap(i.difficulty) + '</td><td>' + i.move_count + ' / ' + rt.par.moves + '</td><td>' +
                fmtTime(i.duration_ms) + ' / ' + fmtTime(rt.par.seconds * 1000) + '</td><td>' + (i.assisted ? 'yes' : 'no') + '</td><td title="' + esc(rt.reason) + '"><b>' + signed(i.rating) + '</b></td></tr>';
        }).join('');

        let check = '';
        if (o.server) {
            const same = o.server.next_difficulty === local.next_difficulty && o.server.score === local.score;
            check = '<p class="check ' + (same ? 'ok' : 'bad') + '">Browser re-check of the server rule: ' + cap(local.next_difficulty) + (same ? ' ✓ same answer' : ' ✗ differs') + '</p>';
        }
        if (o.lastStart && Number(o.lastStart.size) === Number(size)) {
            const ok = o.lastStart.predicted === o.lastStart.generated;
            check += '<p class="check ' + (ok ? 'ok' : 'bad') + '">' + (o.playing ? 'This' : 'Last') + ' puzzle: predicted <b>' + cap(o.lastStart.predicted) +
                '</b>, generated at <b>' + cap(o.lastStart.generated) + '</b> ' + (ok ? '✓ match' : '✗ mismatch') + '</p>';
        }

        const abandonedRows = abandoned.slice().sort((a, b) => String(b.started_at).localeCompare(String(a.started_at))).slice(0, 4).map(r =>
            '<li><span class="pill pill-muted">ignored</span> #' + esc(r.game_id) + ' · ' + esc(shortDate(r.started_at)) + ' · ' + r.size + '×' + r.size + ' ' + cap(r.difficulty) +
            ' — <i>not an adaptation input</i></li>').join('');

        el.innerHTML =
            '<div class="predict">' +
                '<div class="predict-label">' + (o.playing ? 'After this puzzle, the next ' : 'Next ') + size + '×' + size + ' puzzle will be generated at</div>' +
                '<div class="predict-value"><span class="big">' + cap(rec.next_difficulty) + '</span>' +
                    '<span class="muted small"> · ' + (o.server ? 'server rule' : o.guest ? 'guest: browser copy of the server rule' : 'browser copy (server unreachable)') + '</span></div>' +
                '<div class="predict-config">' + A().shuffleDepth(size, rec.next_difficulty) + ' shuffle slides · par ' + par.moves + ' moves / ' + fmtTime(par.seconds * 1000) +
                    ' · ' + allow.hint + ' hints + ' + allow.preview + ' previews</div>' +
            '</div>' +
            '<div class="inputs">' +
                '<span class="pill pill-good">' + rec.inputs.length + ' completed ' + size + '×' + size + ' run' + (rec.inputs.length === 1 ? '' : 's') + ' read (max 3)</span> ' +
                '<span class="pill pill-muted">' + abandonedHere.length + ' abandoned ' + size + '×' + size + ' = ignored</span>' +
            '</div>' +
            '<p class="calc">' + calc + '</p>' +
            (rows ? '<div class="table-scroll"><table class="data-table compact"><thead><tr><th>Game</th><th>Level</th><th>Moves / par</th><th>Time / par</th><th>Help</th><th>Rating</th></tr></thead><tbody>' + rows + '</tbody></table></div>' : '') +
            check +
            (abandonedRows ? '<details class="trace" open><summary>Abandoned runs (not inputs)</summary><ul class="abandoned-list">' + abandonedRows + '</ul></details>' : '') +
            '<details class="trace"><summary>How the rule works</summary>' +
                '<p class="small">Each <b>completed</b> run at this board size is rated: <b>+1</b> within par moves and par time with no hints or previews; <b>−1</b> over twice par moves or twice par time; <b>0</b> otherwise.</p>' +
                '<p class="small">With 3 completed runs, a sum of +2 or more moves one level up from the latest run, −2 or less moves one level down; otherwise the level stays. With fewer than 3 it stays at the latest level (Easy if none).</p>' +
                '<p class="small">A run only becomes <b>completed</b> inside the server\'s completion step: it replays every clicked move from the stored starting board, checks the board is solved, and records the result with the database clock in one transaction. The on-screen timer and the "solved" animation can\'t do this, and abandoning (giving up, changing board, closing the page, or starting another puzzle) never reaches it — so abandoned runs are kept for statistics but never counted by the rule.</p>' +
            '</details>';
    }

    global.Analytics = {
        localStats: localStats,
        renderSummary: renderSummary,
        renderDashboard: renderDashboard,
        renderAdaptation: renderAdaptation,
        shortDate: shortDate
    };
})(window);
