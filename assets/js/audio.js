/*
 * audio.js — Music and sound effects, synthesised with the Web Audio API
 * (no audio files to download).
 *
 * • Nothing makes a sound until the player presses a button: the AudioContext
 *   is created inside a click handler (browser autoplay rules).
 * • Music has an explicit stop control (toggleMusic / stopMusic).
 * • setIntensity(0..1) makes the music build up during play: tempo rises and
 *   extra layers (bass → sleigh bells → counter-melody) fade in.
 *
 * The melody is the chorus of "Jingle Bells" (J. Pierpont, 1857 — public domain).
 */
(function (global) {
    'use strict';

    // [midi note, beats]; 0 = rest
    const MELODY = [
        [76, 1], [76, 1], [76, 2], [76, 1], [76, 1], [76, 2],
        [76, 1], [79, 1], [72, 1.5], [74, 0.5], [76, 4],
        [77, 1], [77, 1], [77, 1.5], [77, 0.5], [77, 1], [76, 1], [76, 1], [76, 0.5], [76, 0.5],
        [76, 1], [74, 1], [74, 1], [76, 1], [74, 2], [79, 2],
        [76, 1], [76, 1], [76, 2], [76, 1], [76, 1], [76, 2],
        [76, 1], [79, 1], [72, 1.5], [74, 0.5], [76, 4],
        [77, 1], [77, 1], [77, 1.5], [77, 0.5], [77, 1], [76, 1], [76, 1], [76, 0.5], [76, 0.5],
        [79, 1], [79, 1], [77, 1], [74, 1], [72, 4]
    ];
    // one bass root per 4-beat bar (16 bars)
    const BASS = [48, 48, 48, 48, 53, 48, 50, 43, 48, 48, 48, 48, 53, 48, 43, 48];
    // counter-melody arpeggio offsets used at high intensity
    const ARP = [0, 4, 7, 12];

    const midiHz = m => 440 * Math.pow(2, (m - 69) / 12);

    class FestiveAudio {
        constructor() {
            this.ctx = null;
            this.master = null;
            this.musicGain = null;
            this.sfxGain = null;
            this.musicOn = false;
            this.sfxOn = true;
            this.intensity = 0;
            this._timer = null;
            this._noise = null;
            this._listeners = [];
            try {
                const p = JSON.parse(global.localStorage.getItem('santa.audio') || '{}');
                if (typeof p.sfx === 'boolean') this.sfxOn = p.sfx;
            } catch (e) { /* ignore */ }
        }

        onChange(fn) { this._listeners.push(fn); }
        _changed() {
            try { global.localStorage.setItem('santa.audio', JSON.stringify({ sfx: this.sfxOn })); } catch (e) { /* ignore */ }
            this._listeners.forEach(fn => fn(this));
        }

        /** Must be called from a user gesture the first time. */
        ensureContext() {
            if (this.ctx) {
                if (this.ctx.state === 'suspended') this.ctx.resume();
                return true;
            }
            const AC = global.AudioContext || global.webkitAudioContext;
            if (!AC) return false;
            this.ctx = new AC();
            this.master = this.ctx.createGain();
            this.master.gain.value = 0.8;
            this.master.connect(this.ctx.destination);
            this.musicGain = this.ctx.createGain();
            this.musicGain.gain.value = 0;
            this.musicGain.connect(this.master);
            this.sfxGain = this.ctx.createGain();
            this.sfxGain.gain.value = 0.6;
            this.sfxGain.connect(this.master);
            // white-noise buffer for sleigh bells and slide whooshes
            const len = this.ctx.sampleRate;
            const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
            const d = buf.getChannelData(0);
            for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
            this._noise = buf;
            return true;
        }

        /* ------------------------- music ------------------------- */
        toggleMusic() {
            if (this.musicOn) this.stopMusic(); else this.startMusic();
            return this.musicOn;
        }

        startMusic() {
            if (!this.ensureContext() || this.musicOn) return;
            this.musicOn = true;
            const t = this.ctx.currentTime;
            this.musicGain.gain.cancelScheduledValues(t);
            this.musicGain.gain.setValueAtTime(this.musicGain.gain.value, t);
            this.musicGain.gain.linearRampToValueAtTime(0.32, t + 0.6);
            this._noteIdx = 0;
            this._beat = 0;            // beat position within the 64-beat loop
            this._nextTime = t + 0.1;
            this._nextBeatTick = 0;    // for bass/bells on whole beats
            this._timer = global.setInterval(() => this._schedule(), 30);
            this._changed();
        }

        stopMusic() {
            if (!this.musicOn) return;
            this.musicOn = false;
            if (this._timer) global.clearInterval(this._timer);
            this._timer = null;
            if (this.ctx) {
                const t = this.ctx.currentTime;
                this.musicGain.gain.cancelScheduledValues(t);
                this.musicGain.gain.setValueAtTime(this.musicGain.gain.value, t);
                this.musicGain.gain.linearRampToValueAtTime(0, t + 0.4);
            }
            this._changed();
        }

        /** 0 = gentle (menu / start of a puzzle), 1 = full band (over par / nearly solved). */
        setIntensity(x) {
            this.intensity = Math.max(0, Math.min(1, x || 0));
        }

        _bpm() {
            return 104 + Math.round(this.intensity * 44);
        }

        _schedule() {
            const ctx = this.ctx;
            const ahead = ctx.currentTime + 0.15;
            while (this._nextTime < ahead) {
                const spb = 60 / this._bpm();
                const [note, beats] = MELODY[this._noteIdx];
                const dur = beats * spb;
                const t = this._nextTime;

                // melody (always)
                if (note) this._tone(midiHz(note), t, dur * 0.9, 'triangle', 0.22, this.musicGain);

                // per-beat layers inside this note's span
                const startBeat = this._beat;
                const endBeat = this._beat + beats;
                for (let b = Math.ceil(startBeat - 1e-6); b < endBeat - 1e-6; b++) {
                    const bt = t + (b - startBeat) * spb;
                    const bar = Math.floor(b / 4) % BASS.length;
                    const inBar = b % 4;
                    if (this.intensity > 0.2 && (inBar === 0 || inBar === 2)) {
                        this._tone(midiHz(BASS[bar]), bt, spb * 1.6, 'sine', 0.28 * Math.min(1, (this.intensity - 0.2) * 3 + 0.4), this.musicGain);
                    }
                    if (this.intensity > 0.45) {
                        this._bells(bt, 0.06 + 0.06 * this.intensity);
                        if (this.intensity > 0.6) this._bells(bt + spb / 2, 0.04 + 0.05 * this.intensity);
                    }
                    if (this.intensity > 0.75) {
                        const root = BASS[bar] + 24;
                        this._tone(midiHz(root + ARP[inBar]), bt, spb * 0.45, 'square', 0.04, this.musicGain);
                    }
                }

                this._beat = endBeat % 64;
                this._nextTime += dur;
                this._noteIdx = (this._noteIdx + 1) % MELODY.length;
                if (this._noteIdx === 0) this._beat = 0;
            }
        }

        _tone(freq, t, dur, type, vol, dest) {
            const ctx = this.ctx;
            const o = ctx.createOscillator();
            const g = ctx.createGain();
            o.type = type;
            o.frequency.setValueAtTime(freq, t);
            g.gain.setValueAtTime(0.0001, t);
            g.gain.exponentialRampToValueAtTime(vol, t + 0.015);
            g.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(0.05, dur));
            o.connect(g);
            g.connect(dest);
            o.start(t);
            o.stop(t + dur + 0.05);
        }

        _bells(t, vol, dest) {
            const ctx = this.ctx;
            const src = ctx.createBufferSource();
            src.buffer = this._noise;
            const hp = ctx.createBiquadFilter();
            hp.type = 'highpass';
            hp.frequency.value = 7000;
            const g = ctx.createGain();
            g.gain.setValueAtTime(vol, t);
            g.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
            src.connect(hp); hp.connect(g); g.connect(dest || this.musicGain);
            src.start(t, Math.random() * 0.5, 0.1);
        }

        /* ------------------------- sound effects ------------------------- */
        setSfx(on) {
            this.sfxOn = !!on;
            this._changed();
        }

        sfx(name) {
            if (!this.sfxOn || !this.ctx) return;
            if (this.ctx.state === 'suspended') this.ctx.resume();
            const t = this.ctx.currentTime + 0.01;
            const out = this.sfxGain;
            switch (name) {
                case 'slide': {
                    const src = this.ctx.createBufferSource();
                    src.buffer = this._noise;
                    const bp = this.ctx.createBiquadFilter();
                    bp.type = 'bandpass'; bp.frequency.setValueAtTime(900, t); bp.frequency.linearRampToValueAtTime(2400, t + 0.08); bp.Q.value = 3;
                    const g = this.ctx.createGain();
                    g.gain.setValueAtTime(0.35, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.1);
                    src.connect(bp); bp.connect(g); g.connect(out);
                    src.start(t, Math.random() * 0.5, 0.12);
                    break;
                }
                case 'invalid':
                    this._tone(196, t, 0.12, 'square', 0.08, out);
                    this._tone(165, t + 0.08, 0.14, 'square', 0.08, out);
                    break;
                case 'hint':
                    [84, 88, 91, 96].forEach((m, i) => this._tone(midiHz(m), t + i * 0.06, 0.35, 'sine', 0.12, out));
                    break;
                case 'preview':
                    this._tone(midiHz(79), t, 0.25, 'triangle', 0.12, out);
                    this._tone(midiHz(84), t + 0.1, 0.35, 'triangle', 0.12, out);
                    break;
                case 'powerup':
                    [72, 76, 79, 84, 88].forEach((m, i) => this._tone(midiHz(m), t + i * 0.045, 0.25, 'triangle', 0.12, out));
                    this._bells(t, 0.2, out);
                    break;
                case 'freeze':
                    [96, 91, 88, 84].forEach((m, i) => this._tone(midiHz(m), t + i * 0.07, 0.4, 'sine', 0.1, out));
                    break;
                case 'gift':
                    [79, 84, 88].forEach((m, i) => { this._tone(midiHz(m), t + i * 0.12, 0.6, 'sine', 0.14, out); this._bells(t + i * 0.12, 0.15, out); });
                    break;
                case 'start':
                    [72, 79].forEach((m, i) => this._tone(midiHz(m), t + i * 0.1, 0.25, 'triangle', 0.12, out));
                    break;
                case 'win': {
                    const seq = [[72, 0], [76, 0.12], [79, 0.24], [84, 0.36], [79, 0.52], [84, 0.64], [88, 0.76]];
                    seq.forEach(([m, dt]) => this._tone(midiHz(m), t + dt, dt > 0.7 ? 1.2 : 0.22, 'triangle', 0.16, out));
                    [60, 64, 67, 72].forEach(m => this._tone(midiHz(m), t + 0.76, 1.3, 'sine', 0.08, out));
                    for (let i = 0; i < 8; i++) this._bells(t + 0.76 + i * 0.09, 0.16, out);
                    break;
                }
                default:
                    break;
            }
        }
    }

    global.FestiveAudio = FestiveAudio;
})(window);
