/*
 * themes.js — Theme selection and appearance, the festive puzzle artwork,
 * background snowfall and the Christmas story display.
 *
 * Performance themes come from the server rule select_theme() in
 * includes/adaptive_functions.php (mirrored in adaptive.js for guests):
 *   latest completed run within par time      → aurora   (Northern Lights)
 *   within 2× par time                        → candy_cane
 *   slower                                    → fireside (cosy and encouraging)
 *   no completed runs yet                     → workshop
 * "Auto" also switches the default workshop look to Midnight after dark.
 * Players can pin any theme. The four game modes (Candy Cane, Midnight,
 * Fireside, Golden) are also themes: picking a mode switches to its look.
 */
(function (global) {
    'use strict';

    const THEMES = {
        workshop: {
            label: "Santa's Workshop", icon: '🎅',
            sky: ['#20407e', '#6f93d8'], ground: '#eef5ff', accent: '#d6455d', glow: '#ffd66b', tree: '#2f8f5b'
        },
        candy_cane: {
            label: 'Candy Cane', icon: '🍬',
            sky: ['#7a1f3d', '#e46a8a'], ground: '#fff4f6', accent: '#c8203f', glow: '#fff1c2', tree: '#2f8f5b'
        },
        aurora: {
            label: 'Northern Lights', icon: '🌌',
            sky: ['#041c2e', '#0d5563'], ground: '#e4fbf7', accent: '#c93f6b', glow: '#9dffd8', tree: '#1d8a66'
        },
        fireside: {
            label: 'Fireside', icon: '🔥',
            sky: ['#3b1c2f', '#b25a3c'], ground: '#fbeee2', accent: '#c4402f', glow: '#ffc46b', tree: '#2e7a4f'
        },
        midnight: {
            label: 'Midnight', icon: '🌙',
            sky: ['#070b1f', '#26336a'], ground: '#cfd9f2', accent: '#b8344d', glow: '#ffe28a', tree: '#1f6e48'
        },
        golden: {
            label: 'Golden', icon: '⭐',
            sky: ['#3a2a6e', '#e0a946'], ground: '#fff6e2', accent: '#c8372f', glow: '#fff1a8', tree: '#2c8650'
        }
    };

    const fmtSec = ms => (Math.round(ms / 100) / 10).toFixed(1) + ' s';

    /** Explain a select_theme() result in words. */
    function reasonFor(sel) {
        if (!sel || !sel.based_on) return 'no finished puzzles yet';
        const b = sel.based_on;
        const t = fmtSec(b.duration_ms);
        if (sel.theme === 'aurora') return 'last puzzle took ' + t + ', within par (' + b.par_seconds + ' s)';
        if (sel.theme === 'candy_cane') return 'last puzzle took ' + t + ', within 2× par (' + (2 * b.par_seconds) + ' s)';
        return 'last puzzle took ' + t + ', over 2× par — warm up by the fire';
    }

    function getPreference() {
        try { return global.localStorage.getItem('santa.theme') || 'auto'; } catch (e) { return 'auto'; }
    }

    function setPreference(v) {
        try { global.localStorage.setItem('santa.theme', v); } catch (e) { /* ignore */ }
    }

    /**
     * @param selection  {theme, based_on} from the server (or Adaptive.selectTheme for guests)
     * @param date       for the night-time variant of the default theme
     */
    function resolve(selection, date) {
        const pref = getPreference();
        if (pref !== 'auto' && THEMES[pref]) return { id: pref, reason: 'chosen by you', auto: false };
        const sel = selection || { theme: 'workshop', based_on: null };
        let id = THEMES[sel.theme] ? sel.theme : 'workshop';
        let reason = reasonFor(sel);
        const hour = (date || new Date()).getHours();
        if (id === 'workshop' && (hour >= 20 || hour < 6)) {
            id = 'midnight';
            reason += ', and it\'s night-time';
        }
        return { id: id, reason: reason, auto: true, serverTheme: sel.theme };
    }

    function apply(themeId) {
        const id = THEMES[themeId] ? themeId : 'workshop';
        document.documentElement.dataset.theme = id;
        return id;
    }

    /* ---------------- puzzle artwork (inline SVG, sliced into tiles) ---------------- */
    const STARS = [[30, 30], [80, 60], [130, 25], [190, 50], [240, 20], [280, 80], [370, 30], [55, 110], [215, 95], [380, 120], [150, 80], [100, 140]];

    function sceneSvg(themeId) {
        const t = THEMES[themeId] || THEMES.workshop;
        const stars = STARS.map(([x, y], i) =>
            `<circle cx="${x}" cy="${y}" r="${i % 3 === 0 ? 2.2 : 1.4}" fill="#fff" opacity="${i % 2 ? 0.9 : 0.6}"/>`).join('');
        const aurora = themeId === 'aurora'
            ? `<path d="M0 90 C80 40 140 120 220 70 S340 40 400 80 L400 130 C330 90 260 140 200 115 S70 90 0 140Z" fill="#7dffc8" opacity=".35"/>
               <path d="M0 60 C90 20 170 90 250 50 S360 30 400 50 L400 80 C330 60 270 100 210 85 S80 60 0 95Z" fill="#9ad7ff" opacity=".25"/>`
            : '';
        const ornaments = [[262, 200, t.accent], [290, 222, t.glow], [250, 245, '#5bb6ff'], [300, 262, t.accent], [270, 283, t.glow], [236, 290, '#ff9ad5'], [316, 296, '#5bb6ff'], [282, 172, '#ff9ad5']]
            .map(([x, y, c]) => `<circle cx="${x}" cy="${y}" r="6" fill="${c}" stroke="#fff" stroke-width="1.5"/>`).join('');
        const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400" preserveAspectRatio="none">
<defs>
<linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${t.sky[0]}"/><stop offset="1" stop-color="${t.sky[1]}"/></linearGradient>
<radialGradient id="glow" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="${t.glow}" stop-opacity=".9"/><stop offset="1" stop-color="${t.glow}" stop-opacity="0"/></radialGradient>
</defs>
<rect width="400" height="400" fill="url(#sky)"/>
${aurora}${stars}
<circle cx="330" cy="70" r="46" fill="url(#glow)"/><circle cx="330" cy="70" r="26" fill="#fff6d8"/>
<path d="M0 250 C70 215 140 235 210 220 S340 200 400 225 L400 400 L0 400Z" fill="${t.ground}" opacity=".55"/>
<g opacity=".85">
 <path d="M104 62 h44 q8 0 10 -12 h8 q-2 20 -18 20 h-40 q-10 0 -10 -14 h6 q0 6 0 6z" fill="${t.accent}"/>
 <path d="M96 76 h64 q8 0 12 -8" stroke="#3a2418" stroke-width="3" fill="none" stroke-linecap="round"/>
 <path d="M106 70 v6 M146 70 v6" stroke="#3a2418" stroke-width="2.5"/>
 <circle cx="120" cy="52" r="7" fill="#d6455d"/><circle cx="120" cy="44" r="4" fill="#fff"/>
</g>
<rect x="38" y="200" width="150" height="110" fill="#8c4a2f"/>
<rect x="38" y="200" width="150" height="110" fill="none" stroke="#5e2f1d" stroke-width="3"/>
<path d="M26 206 L113 140 L200 206Z" fill="${t.accent}"/>
<path d="M26 206 L113 140 L200 206" fill="none" stroke="#fff" stroke-width="7" stroke-linejoin="round"/>
<rect x="150" y="150" width="20" height="38" fill="#6b3a24"/><rect x="146" y="146" width="28" height="9" fill="#fff"/>
<rect x="56" y="228" width="34" height="30" rx="3" fill="${t.glow}"/><path d="M73 228v30M56 243h34" stroke="#8c4a2f" stroke-width="3"/>
<rect x="136" y="228" width="34" height="30" rx="3" fill="${t.glow}"/><path d="M153 228v30M136 243h34" stroke="#8c4a2f" stroke-width="3"/>
<rect x="98" y="258" width="30" height="52" rx="14" fill="#5e2f1d"/><circle cx="122" cy="286" r="3" fill="${t.glow}"/>
<circle cx="113" cy="182" r="12" fill="#2f8f5b"/><circle cx="113" cy="182" r="6" fill="${t.ground}"/>
<path d="M276 110 L226 190 L252 190 L214 250 L244 250 L204 312 L348 312 L308 250 L338 250 L300 190 L326 190Z" fill="${t.tree}"/>
<rect x="266" y="312" width="20" height="22" fill="#6b3a24"/>
<path d="M276 92 l6 13 14 1 -11 9 4 14 -13 -8 -13 8 4 -14 -11 -9 14 -1z" fill="${t.glow}" stroke="#fff" stroke-width="1"/>
${ornaments}
<rect x="214" y="318" width="40" height="34" rx="3" fill="${t.accent}"/><rect x="230" y="318" width="8" height="34" fill="${t.glow}"/>
<rect x="300" y="324" width="48" height="28" rx="3" fill="#4f8fe0"/><rect x="320" y="324" width="8" height="28" fill="#fff"/>
<rect x="352" y="300" width="30" height="52" rx="3" fill="${t.glow}"/><rect x="352" y="320" width="30" height="7" fill="${t.accent}"/>
<circle cx="40" cy="352" r="24" fill="#fff"/><circle cx="40" cy="316" r="16" fill="#fff"/>
<circle cx="35" cy="313" r="2" fill="#222"/><circle cx="45" cy="313" r="2" fill="#222"/><path d="M40 318 l10 3 -10 2z" fill="#f08a24"/>
<rect x="28" y="296" width="24" height="5" fill="#222"/><rect x="32" y="282" width="16" height="15" fill="#222"/>
<path d="M0 340 C90 320 170 350 260 338 S360 330 400 345 L400 400 L0 400Z" fill="${t.ground}"/>
</svg>`;
        return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg.replace(/\n\s*/g, ''));
    }

    /* ---------------- background snowfall ---------------- */
    function prefersReducedMotion() {
        return !!(global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches);
    }

    function effectsEnabled() {
        try { return global.localStorage.getItem('santa.effects') !== 'off'; } catch (e) { return true; }
    }

    function setEffects(on) {
        try { global.localStorage.setItem('santa.effects', on ? 'on' : 'off'); } catch (e) { /* ignore */ }
        document.documentElement.classList.toggle('effects-off', !on);
        if (on) startSnow(); else stopSnow();
    }

    function startSnow(count) {
        stopSnow();
        if (prefersReducedMotion() || !effectsEnabled()) return;
        const layer = document.createElement('div');
        layer.className = 'snow-layer';
        layer.setAttribute('aria-hidden', 'true');
        const n = count || 36;
        for (let i = 0; i < n; i++) {
            const f = document.createElement('span');
            f.className = 'snowflake';
            const size = 3 + Math.random() * 6;
            f.style.left = (Math.random() * 100).toFixed(2) + 'vw';
            f.style.width = f.style.height = size.toFixed(1) + 'px';
            f.style.opacity = (0.35 + Math.random() * 0.55).toFixed(2);
            f.style.animationDuration = (9 + Math.random() * 12).toFixed(1) + 's, ' + (3 + Math.random() * 3).toFixed(1) + 's';
            f.style.animationDelay = (-Math.random() * 20).toFixed(1) + 's, 0s';
            layer.appendChild(f);
        }
        document.body.appendChild(layer);
    }

    function stopSnow() {
        document.querySelectorAll('.snow-layer').forEach(el => el.remove());
    }

    /* ---------------- Christmas story mode ---------------- */
    /**
     * Render the story from story.php ({progress, chapters}). Chapters unlock
     * one at a time: finishing a puzzle of the current chapter's board size
     * reveals the next (see includes/story_functions.php).
     */
    function renderStory(el, story, opts) {
        if (!el) return;
        opts = opts || {};
        el.innerHTML = '';
        if (!story) {
            const p = document.createElement('p');
            p.className = 'muted small';
            p.innerHTML = opts.guest
                ? 'Santa\'s story is saved to your account. <a href="login.php">Log in</a> to read it as you solve puzzles.'
                : (opts.error ? 'The story could not be loaded (' + escapeHtml(opts.error) + ').' : 'Loading the story…');
            el.appendChild(p);
            return;
        }
        const prog = story.progress || { unlocked: 1, finished: false };
        const chapters = story.chapters || [];
        const cur = chapters.find(c => c.chapter === prog.unlocked) || chapters[0];
        if (cur) {
            const box = document.createElement('div');
            box.className = 'story-current';
            box.innerHTML = '<div class="story-icon" aria-hidden="true">📖</div><div><h4></h4><p></p><p class="small muted story-goal"></p></div>';
            box.querySelector('h4').textContent = 'Chapter ' + cur.chapter + ': ' + (cur.title || '');
            box.querySelector('p').textContent = cur.body || '';
            box.querySelector('.story-goal').textContent = prog.finished
                ? '🎉 Story complete — Santa is ready for take-off!'
                : 'Finish a ' + cur.required_size + '×' + cur.required_size + ' puzzle to continue the story.';
            el.appendChild(box);
        }
        const list = document.createElement('ol');
        list.className = 'story-list';
        chapters.forEach(c => {
            const li = document.createElement('li');
            li.className = c.unlocked ? 'is-unlocked' : 'is-locked';
            li.textContent = c.unlocked
                ? 'Chapter ' + c.chapter + ': ' + c.title
                : '🔒 Chapter ' + c.chapter + ' — needs a ' + c.required_size + '×' + c.required_size + ' solve';
            list.appendChild(li);
        });
        el.appendChild(list);
    }

    function escapeHtml(s) {
        return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    }

    global.Themes = {
        THEMES: THEMES,
        resolve: resolve,
        reasonFor: reasonFor,
        apply: apply,
        getPreference: getPreference,
        setPreference: setPreference,
        sceneSvg: sceneSvg,
        prefersReducedMotion: prefersReducedMotion,
        effectsEnabled: effectsEnabled,
        setEffects: setEffects,
        startSnow: startSnow,
        stopSnow: stopSnow,
        renderStory: renderStory
    };
})(window);
