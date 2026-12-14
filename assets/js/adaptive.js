/*
 * adaptive.js — Difficulty prediction and player skill calculations.
 *
 * This is a line-for-line JavaScript copy of the server rule in
 * includes/adaptive_functions.php (and the par/allowance constants in
 * includes/functions.php + includes/reward_functions.php). The server is the
 * source of truth for logged-in players; this copy is used to
 *   • run the same rule for guests (who have no server history), and
 *   • re-check the server's answer in the browser so the prediction can be
 *     verified on screen before the next puzzle is started.
 *
 * THE RULE (per board size, completed runs only)
 *   rating of one completed run:
 *     −1  moves > 2 × par moves  OR  time > 2 × par time
 *     +1  moves ≤ par moves AND time ≤ par time AND no hints/previews used
 *      0  anything else
 *   recommendation for a size:
 *     no completed runs at that size  → easy
 *     fewer than 3                    → stay at the latest run's difficulty
 *     exactly the last 3              → sum ≥ +2: one level up · sum ≤ −2: one level down · else stay
 *   Abandoned runs are filtered out before anything is counted, so they can
 *   never change the result.
 */
(function (global) {
    'use strict';

    const DIFFICULTIES = ['easy', 'medium', 'hard'];
    const WINDOW = 3;
    const RUN_ALLOWANCE = {
        easy: { hint: 3, preview: 3 },
        medium: { hint: 2, preview: 2 },
        hard: { hint: 1, preview: 1 }
    };
    const DISPLAY_SECONDS = { hint: 4, preview: 5 };

    function shuffleDepth(size, difficulty) {
        const n = Number(size);
        return { easy: 2 * n, medium: n * n, hard: 4 * n * n }[difficulty];
    }

    function parFor(size, difficulty) {
        const n = Number(size);
        const moves = Math.min(3 * shuffleDepth(n, difficulty), 2 * n * n * n);
        return { moves: moves, seconds: 3 * moves + 10 };
    }

    function assists(run) {
        return (Number(run.hints_used) || 0) + (Number(run.previews_used) || 0);
    }

    /** −1 / 0 / +1 with the reason, for display. */
    function rateRun(run) {
        const par = parFor(run.size, run.difficulty);
        const moves = Number(run.move_count);
        const ms = Number(run.duration_ms);
        if (moves > 2 * par.moves || ms > 2000 * par.seconds) {
            return { rating: -1, par: par, reason: moves > 2 * par.moves ? 'over 2× par moves' : 'over 2× par time' };
        }
        if (moves <= par.moves && ms <= 1000 * par.seconds && assists(run) === 0) {
            return { rating: 1, par: par, reason: 'within par moves and time, unassisted' };
        }
        const why = [];
        if (moves > par.moves) why.push('over par moves');
        if (ms > 1000 * par.seconds) why.push('over par time');
        if (assists(run) > 0) why.push('used help');
        return { rating: 0, par: par, reason: why.join(', ') || 'average' };
    }

    /** Newest first, like ORDER BY finished_at DESC, game_id DESC. */
    function newestFirst(a, b) {
        const t = String(b.finished_at || '').localeCompare(String(a.finished_at || ''));
        return t !== 0 ? t : (Number(b.game_id) || 0) - (Number(a.game_id) || 0);
    }

    /** The only runs the rule may look at. */
    function completedRuns(runs, size, limit) {
        let list = (runs || []).filter(r => r && r.status === 'completed');
        if (size != null) list = list.filter(r => Number(r.size) === Number(size));
        list.sort(newestFirst);
        return limit ? list.slice(0, limit) : list;
    }

    /** Same output shape as the server's recommend_difficulty(). */
    function recommend(runs, size) {
        const window = completedRuns(runs, size, WINDOW);
        const current = window.length ? window[0].difficulty : 'easy';
        let total = 0;
        const inputs = window.map(run => {
            const r = rateRun(run);
            total += r.rating;
            return {
                game_id: run.game_id,
                difficulty: run.difficulty,
                move_count: Number(run.move_count),
                duration_ms: Number(run.duration_ms),
                assisted: assists(run) > 0,
                rating: r.rating,
                reason: r.reason,
                par: r.par
            };
        });
        let level = DIFFICULTIES.indexOf(current);
        if (level < 0) level = 0;
        if (window.length === WINDOW) {
            if (total >= 2) level = Math.min(level + 1, DIFFICULTIES.length - 1);
            else if (total <= -2) level = Math.max(level - 1, 0);
        }
        const next = DIFFICULTIES[level];
        return {
            size: Number(size),
            current_difficulty: current,
            next_difficulty: next,
            score: total,
            inputs: inputs,
            par: parFor(size, next),
            allowance: RUN_ALLOWANCE[next]
        };
    }

    /** Festive theme from the latest completed run (any size): ≤ par aurora, ≤ 2× par candy cane, slower fireside. */
    function themeForTime(durationMs, parSeconds) {
        if (durationMs <= 1000 * parSeconds) return 'aurora';
        return durationMs <= 2000 * parSeconds ? 'candy_cane' : 'fireside';
    }

    function selectTheme(runs) {
        const latest = completedRuns(runs, null, 1)[0];
        if (!latest) return { theme: 'workshop', based_on: null };
        const par = parFor(latest.size, latest.difficulty);
        return {
            theme: themeForTime(Number(latest.duration_ms), par.seconds),
            based_on: { game_id: latest.game_id, duration_ms: Number(latest.duration_ms), par_seconds: par.seconds }
        };
    }

    function label(d) {
        return d ? d.charAt(0).toUpperCase() + d.slice(1) : '–';
    }

    global.Adaptive = {
        DIFFICULTIES: DIFFICULTIES,
        WINDOW: WINDOW,
        RUN_ALLOWANCE: RUN_ALLOWANCE,
        DISPLAY_SECONDS: DISPLAY_SECONDS,
        shuffleDepth: shuffleDepth,
        parFor: parFor,
        rateRun: rateRun,
        completedRuns: completedRuns,
        recommend: recommend,
        themeForTime: themeForTime,
        selectTheme: selectTheme,
        label: label
    };
})(window);
