/*
 * puzzle.js — Board generation, tile movement, shuffling and board sizes.
 *
 * Pure logic only: no DOM, no timers, no storage. Every function takes a board
 * (flat array, 0 = the empty slot) and returns new values, so the same code is
 * used by the live game, the hint system and the tests you run in the console.
 *
 * Move model: a "slide" moves every tile between a clicked tile and the empty
 * slot one step toward the empty slot (row or column slide). One slide = one move.
 * A move is identified by the index the blank travels TO (the clicked tile's index).
 */
(function (global) {
    'use strict';

    const SIZES = [3, 4, 6, 8, 10];
    const DEFAULT_SIZE = 4;

    /* ---------- deterministic randomness (so a puzzle can be stored & replayed by seed) ---------- */
    function mulberry32(seed) {
        let a = seed >>> 0;
        return function () {
            a = (a + 0x6D2B79F5) >>> 0;
            let t = a;
            t = Math.imul(t ^ (t >>> 15), t | 1);
            t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
    }

    function randomSeed() {
        if (global.crypto && global.crypto.getRandomValues) {
            const buf = new Uint32Array(1);
            global.crypto.getRandomValues(buf);
            return buf[0] >>> 1;
        }
        return Math.floor(Math.random() * 2147483647);
    }

    /* ---------- geometry helpers ---------- */
    const rowOf = (i, n) => Math.floor(i / n);
    const colOf = (i, n) => i % n;

    function isValidSize(n) {
        return SIZES.indexOf(Number(n)) !== -1;
    }

    function sameLine(a, b, n) {
        return rowOf(a, n) === rowOf(b, n) || colOf(a, n) === colOf(b, n);
    }

    function sameLine3(a, b, c, n) {
        return (rowOf(a, n) === rowOf(b, n) && rowOf(b, n) === rowOf(c, n)) ||
               (colOf(a, n) === colOf(b, n) && colOf(b, n) === colOf(c, n));
    }

    function isAdjacent(a, b, n) {
        return Math.abs(rowOf(a, n) - rowOf(b, n)) + Math.abs(colOf(a, n) - colOf(b, n)) === 1;
    }

    /* ---------- boards ---------- */
    function createSolved(n) {
        const board = [];
        for (let i = 1; i < n * n; i++) board.push(i);
        board.push(0);
        return board;
    }

    function blankIndex(board) {
        return board.indexOf(0);
    }

    function isSolved(board) {
        const last = board.length - 1;
        if (board[last] !== 0) return false;
        for (let i = 0; i < last; i++) {
            if (board[i] !== i + 1) return false;
        }
        return true;
    }

    /** Number of numbered tiles already in their home slot. */
    function countCorrect(board) {
        let c = 0;
        for (let i = 0; i < board.length; i++) {
            if (board[i] !== 0 && board[i] === i + 1) c++;
        }
        return c;
    }

    /** 0..1 — how close the board is to solved (fraction of tiles at home). */
    function progress(board) {
        return countCorrect(board) / (board.length - 1);
    }

    /** Sum of Manhattan distances of every tile from its home (used for analytics). */
    function manhattan(board, n) {
        let d = 0;
        for (let i = 0; i < board.length; i++) {
            const v = board[i];
            if (v === 0) continue;
            const home = v - 1;
            d += Math.abs(rowOf(i, n) - rowOf(home, n)) + Math.abs(colOf(i, n) - colOf(home, n));
        }
        return d;
    }

    /** Indices of tiles that can be slid right now (every tile in the blank's row or column). */
    function movableIndices(board, n) {
        const b = blankIndex(board);
        const out = [];
        for (let i = 0; i < board.length; i++) {
            if (i !== b && sameLine(i, b, n)) out.push(i);
        }
        return out;
    }

    /**
     * Row/column slide. Clicking a tile in the blank's row or column pushes that
     * tile and every tile between it and the blank one step toward the blank.
     * Returns null for an illegal move; never mutates the input.
     */
    function slide(board, n, tileIndex) {
        const b = blankIndex(board);
        if (tileIndex === b || tileIndex < 0 || tileIndex >= board.length || !sameLine(tileIndex, b, n)) {
            return null;
        }
        const step = rowOf(tileIndex, n) === rowOf(b, n)
            ? (tileIndex > b ? 1 : -1)
            : (tileIndex > b ? n : -n);
        const next = board.slice();
        const moved = [];
        let cur = b;
        while (cur !== tileIndex) {
            const from = cur + step;
            next[cur] = board[from];
            moved.push({ value: board[from], from: from, to: cur });
            cur = from;
        }
        next[tileIndex] = 0;
        return { board: next, moved: moved, blankFrom: b, blankTo: tileIndex };
    }

    /** Index of the tile that moves into the blank when pressing an arrow key (or -1). */
    function indexForDirection(board, n, dir) {
        const b = blankIndex(board);
        const r = rowOf(b, n), c = colOf(b, n);
        // Arrow = direction the TILE travels, so ArrowLeft pulls the tile right of the blank.
        switch (dir) {
            case 'left': return c < n - 1 ? b + 1 : -1;
            case 'right': return c > 0 ? b - 1 : -1;
            case 'up': return r < n - 1 ? b + n : -1;
            case 'down': return r > 0 ? b - n : -1;
            default: return -1;
        }
    }

    /**
     * Strategic shuffle: start from the solved board and perform `depth` random
     * row/column slides that ALTERNATE axis. Alternating guarantees that no slide
     * merges with or cancels the previous one, so every shuffle move is a real
     * move and `shuffleMoves` is an honest upper bound on the solution length.
     *
     * The reversed blank path is a guaranteed solution path (stored with the
     * puzzle and used as the seed of the hint system).
     */
    function shuffle(n, depth, seed) {
        const rng = mulberry32(seed);
        let board = createSolved(n);
        const blankPath = [blankIndex(board)];
        let lastAxis = null;
        let moves = 0;
        const hardCap = depth + 200;

        while ((moves < depth || isSolved(board)) && moves < hardCap) {
            const b = blankIndex(board);
            const axis = lastAxis === 'row' ? 'col'
                : lastAxis === 'col' ? 'row'
                : (rng() < 0.5 ? 'row' : 'col');
            const r = rowOf(b, n), c = colOf(b, n);
            const k = Math.floor(rng() * (n - 1));
            const target = axis === 'row'
                ? r * n + (k >= c ? k + 1 : k)
                : (k >= r ? k + 1 : k) * n + c;
            board = slide(board, n, target).board;
            blankPath.push(target);
            lastAxis = axis;
            moves++;
        }

        return {
            board: board,
            blankPath: blankPath,
            solutionPath: blankPath.slice(0, -1).reverse(),
            shuffleMoves: moves
        };
    }

    /**
     * Replay clicked positions from a starting board (same as replay_moves() in
     * includes/functions.php). Returns the final board, or null on an illegal move.
     */
    function replay(board, n, moves) {
        let b = board.slice();
        for (let i = 0; i < moves.length; i++) {
            const res = slide(b, n, moves[i]);
            if (!res) return null;
            b = res.board;
        }
        return b;
    }

    /**
     * Next tile to click on the way back to solved (same as hint_move() in
     * includes/reward_functions.php). `path` is the scramble's blank positions
     * (starting solved) followed by the player's clicks. Consecutive slides
     * along one line are merged, so detours cancel out.
     */
    function hintMove(path, n) {
        const stack = [];
        path.forEach(pos => {
            const k = stack.length;
            if (k >= 2) {
                const a = stack[k - 2], b = stack[k - 1];
                const sameRow = rowOf(a, n) === rowOf(b, n) && rowOf(b, n) === rowOf(pos, n);
                const sameCol = colOf(a, n) === colOf(b, n) && colOf(b, n) === colOf(pos, n);
                if (sameRow || sameCol) stack.pop();
            }
            if (stack[stack.length - 1] !== pos) stack.push(pos);
        });
        return stack.length > 1 ? stack[stack.length - 2] : null;
    }

    /**
     * Build a puzzle locally (guest mode) the same way the server's
     * generate_puzzle() does: `shuffleMoves` alternating row/column slides.
     */
    function generate(config) {
        const n = isValidSize(config.size) ? Number(config.size) : DEFAULT_SIZE;
        const seed = config.seed != null ? (config.seed >>> 0) : randomSeed();
        const s = shuffle(n, Math.max(2, Math.round(config.shuffleMoves || n * 2)), seed);
        return {
            size: n,
            seed: seed,
            shuffleMoves: s.shuffleMoves,
            board: s.board,
            blankPath: s.blankPath,
            solutionPath: s.solutionPath
        };
    }

    global.Puzzle = {
        SIZES: SIZES,
        DEFAULT_SIZE: DEFAULT_SIZE,
        isValidSize: isValidSize,
        mulberry32: mulberry32,
        randomSeed: randomSeed,
        rowOf: rowOf,
        colOf: colOf,
        sameLine: sameLine,
        sameLine3: sameLine3,
        isAdjacent: isAdjacent,
        createSolved: createSolved,
        blankIndex: blankIndex,
        isSolved: isSolved,
        countCorrect: countCorrect,
        progress: progress,
        manhattan: manhattan,
        movableIndices: movableIndices,
        slide: slide,
        indexForDirection: indexForDirection,
        shuffle: shuffle,
        replay: replay,
        hintMove: hintMove,
        generate: generate
    };
})(window);
