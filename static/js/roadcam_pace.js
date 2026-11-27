// The camera view's playout buffer (roadcam.js): encoded frames wait here a moment and go to the decoder at the
// pace the camera took them, not the pace Wi-Fi delivered them.
//
// Each frame carries the comma's capture time. The two clocks are unrelated, so only differences count: the
// smallest (arrival - capture) seen lately is "as fast as the link gets", and a frame's lateness is how far its own
// difference is above that. A frame is released at capture + that smallest difference + a delay just over the
// lateness nearly all recent frames had (their 90th percentile + a margin, between MIN and MAX). On a steady link
// that is about 50 ms; on a link that delivers in bunches it grows, to at most a quarter second.
//
// It holds encoded frames, never decoded ones: a hardware decoder has only a few output buffers, and holding them
// stalls it (roadcam.js MAX_HELD).

export const PACE = {
  minMs: 50,        // never less delay than one frame (20 frames a second)
  maxMs: 250,       // never more: past this the picture is shown late rather than held longer
  marginMs: 20,
  lags: 100,        // lateness samples kept (5 s)
  bucketMs: 5000,   // the smallest difference is taken over the last BUCKETS of these, so clock drift can't pin it
  buckets: 6,
  maxQueue: 14,     // frames (0.7 s): more than this and the link has fallen behind, so everything goes at once
  restartMs: 10000, // a difference this far above the smallest: the comma restarted (a new clock)
};

export class Pacer {
  constructor(opts = {}) {
    this.o = { ...PACE, ...opts };
    this.reset();
  }

  /** Forget the link's history and the queue (a new connection). */
  reset() {
    this.queue = [];
    this.lagList = [];
    this.mins = [];       // [{ at, min }] one per bucket
    this.delay = this.o.minMs;
  }

  /** Drop the queued frames only (a camera switch, a decoder restart). */
  clear() { this.queue = []; }

  get length() { return this.queue.length; }

  /** The smallest (arrival - capture) over the recent buckets, or null before the first stamped frame. */
  get best() {
    let b = null;
    for (const m of this.mins) if (b == null || m.min < b) b = m.min;
    return b;
  }

  push(frame, nowMs) {
    const stamp = Number.isFinite(frame?.tsNs) && frame.tsNs > 0 ? frame.tsNs / 1e6 : null;
    if (stamp != null) {
      const off = nowMs - stamp;
      let best = this.best;
      if (best != null && Math.abs(off - best) > this.o.restartMs) { this.mins = []; this.lagList = []; best = null; }
      const last = this.mins[this.mins.length - 1];
      if (!last || nowMs - last.at >= this.o.bucketMs) {
        this.mins.push({ at: nowMs, min: off });
        if (this.mins.length > this.o.buckets) this.mins.shift();
      } else if (off < last.min) last.min = off;
      this.lagList.push(Math.max(0, off - (best == null ? off : Math.min(best, off))));
      if (this.lagList.length > this.o.lags) this.lagList.shift();
      const sorted = [...this.lagList].sort((a, b) => a - b);
      const p90 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.9))];
      this.delay = Math.min(this.o.maxMs, Math.max(this.o.minMs, p90 + this.o.marginMs));
    }
    this.queue.push({ frame, stamp });
  }

  /** When the frame at the head of the queue is due (ms, the page's clock), or null with an empty queue. */
  dueAt() {
    const head = this.queue[0];
    if (!head) return null;
    const best = this.best;
    return head.stamp == null || best == null ? -Infinity : head.stamp + best + this.delay;
  }

  /** The next frame if its time has come (or the queue has grown too long to keep pacing), else null. */
  next(nowMs) {
    if (!this.queue.length) return null;
    if (this.queue.length > this.o.maxQueue || this.dueAt() <= nowMs) return this.queue.shift().frame;
    return null;
  }

  /** Without removing it. */
  peek() { return this.queue.length ? this.queue[0].frame : null; }

  /** Throw away the head (a frame that can't be used: before the first keyframe). */
  drop() { this.queue.shift(); }
}
