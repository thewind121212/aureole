import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ActivityResponse, ExploreDownloadJob } from "@/api";
import { ACTIVE_POLL_MS, createActivityStore, IDLE_POLL_MS, type ActivityDeps } from "./activityStore.ts";

// The rules below are the ones the old ActivityProvider effect followed; each test names one.

interface Pending<T> {
  signal: AbortSignal;
  resolve(value: T): void;
  reject(error: Error): void;
}

function harness() {
  let now = 0;
  let nextId = 1;
  const timers = new Map<number, { at: number; run: () => void }>();
  const requests: Pending<ActivityResponse>[] = [];
  const downloads: Pending<ExploreDownloadJob>[] = [];
  const downloadCalls: { slug: string; episode_idx?: number }[] = [];
  const visibility = new Set<() => void>();
  let visible = true;

  const deps: ActivityDeps = {
    getActivity: (signal) => new Promise((resolve, reject) => requests.push({ signal, resolve, reject })),
    exploreDownload: (payload) => {
      downloadCalls.push(payload);
      return new Promise((resolve, reject) => downloads.push({ signal: new AbortController().signal, resolve, reject }));
    },
    setTimeout: (run, ms) => {
      const id = nextId++;
      timers.set(id, { at: now + ms, run });
      return id;
    },
    clearTimeout: (id) => {
      if (id !== undefined) timers.delete(id);
    },
    visible: () => visible,
    onVisibilityChange: (listener) => {
      visibility.add(listener);
      return () => visibility.delete(listener);
    },
  };

  const activity = createActivityStore(deps);
  return {
    ...activity,
    requests,
    downloads,
    downloadCalls,
    timers,
    get state() {
      return activity.store.getState();
    },
    /** When the one pending timer fires, in ms from now; null when none. */
    nextTimer() {
      assert.ok(timers.size <= 1, "at most one poll timer");
      const [timer] = timers.values();
      return timer ? timer.at - now : null;
    },
    advance(ms: number) {
      now += ms;
      for (const [id, timer] of [...timers]) {
        if (timer.at <= now) {
          timers.delete(id);
          timer.run();
        }
      }
    },
    setVisible(value: boolean) {
      visible = value;
      for (const listener of visibility) listener();
    },
    listeners: () => visibility.size,
  };
}

/** Lets awaited promises settle. */
const settle = () => new Promise((resolve) => setImmediate(resolve));

function answer(extra: Partial<ActivityResponse> = {}): ActivityResponse {
  return { revision: 1, connected: true, checked_at: null, error: null, downloads: [], ...extra };
}

function job(id: string, status: ExploreDownloadJob["status"] = "queued"): ExploreDownloadJob {
  return { id, status } as ExploreDownloadJob;
}

function exploreQueue(queued: ExploreDownloadJob[] = [], active: ExploreDownloadJob | null = null) {
  return { explore_downloads: { enabled: true, active, queued, recent: [] } };
}

describe("activity polling", () => {
  it("asks at once, then every 15 s while nothing runs", async () => {
    const h = harness();
    h.poll();
    assert.equal(h.requests.length, 1);
    h.requests[0]!.resolve(answer());
    await settle();
    assert.deepEqual(h.state.activity, answer());
    assert.equal(h.nextTimer(), IDLE_POLL_MS);
    h.advance(IDLE_POLL_MS);
    assert.equal(h.requests.length, 2);
  });

  it("asks every 3 s while anything runs", async () => {
    const busy: Partial<ActivityResponse>[] = [
      { downloads: [{} as ActivityResponse["downloads"][number]] },
      { chapter_scan: { phase: "scanning" } as ActivityResponse["chapter_scan"] },
      { subtitle_translate: { active: {}, queue: [] } as unknown as ActivityResponse["subtitle_translate"] },
      { subtitle_translate: { active: null, queue: [{}] } as unknown as ActivityResponse["subtitle_translate"] },
      exploreQueue([], job("a", "downloading")),
      exploreQueue([job("b")]),
    ];
    for (const extra of busy) {
      const h = harness();
      h.poll();
      h.requests[0]!.resolve(answer(extra));
      await settle();
      assert.equal(h.nextTimer(), ACTIVE_POLL_MS, JSON.stringify(extra));
    }
    const h = harness();
    h.poll();
    h.requests[0]!.resolve(answer({ chapter_scan: { phase: "idle" } as ActivityResponse["chapter_scan"] }));
    await settle();
    assert.equal(h.nextTimer(), IDLE_POLL_MS);
  });

  it("keeps the same object while the answer does not change", async () => {
    const h = harness();
    h.poll();
    h.requests[0]!.resolve(answer());
    await settle();
    const first = h.state.activity;
    h.advance(IDLE_POLL_MS);
    h.requests[1]!.resolve(answer());
    await settle();
    assert.equal(h.state.activity, first);
    h.advance(IDLE_POLL_MS);
    h.requests[2]!.resolve(answer({ revision: 2 }));
    await settle();
    assert.equal(h.state.activity?.revision, 2);
  });

  it("marks a failed poll stale, keeps the last answer, and tries again in 15 s", async () => {
    const h = harness();
    h.poll();
    h.requests[0]!.resolve(answer({ downloads: [{} as ActivityResponse["downloads"][number]] }));
    await settle();
    h.advance(ACTIVE_POLL_MS);
    h.requests[1]!.reject(new Error("offline"));
    await settle();
    assert.equal(h.state.stale, true);
    assert.equal(h.state.activity?.downloads.length, 1);
    assert.equal(h.nextTimer(), IDLE_POLL_MS);
    h.advance(IDLE_POLL_MS);
    h.requests[2]!.resolve(answer());
    await settle();
    assert.equal(h.state.stale, false);
  });

  it("stops polling while the page is hidden and asks again when it is shown", async () => {
    const h = harness();
    h.poll();
    h.requests[0]!.resolve(answer());
    await settle();
    h.setVisible(false);
    assert.equal(h.nextTimer(), null);
    h.setVisible(true);
    assert.equal(h.requests.length, 2);
  });

  it("does not schedule the next poll when an answer arrives while hidden", async () => {
    const h = harness();
    h.poll();
    h.setVisible(false);
    h.requests[0]!.resolve(answer());
    await settle();
    assert.deepEqual(h.state.activity, answer());
    assert.equal(h.nextTimer(), null);
  });

  it("refresh drops the question in flight and asks again", async () => {
    const h = harness();
    h.poll();
    h.refresh();
    assert.equal(h.requests[0]!.signal.aborted, true);
    assert.equal(h.requests.length, 2);
    h.requests[0]!.resolve(answer({ revision: 9 }));
    h.requests[1]!.resolve(answer({ revision: 2 }));
    await settle();
    assert.equal(h.state.activity?.revision, 2);
    assert.equal(h.timers.size, 1);
  });

  it("refresh does nothing before polling starts", () => {
    const h = harness();
    h.refresh();
    assert.equal(h.requests.length, 0);
  });

  it("stopping aborts, cancels the timer, ignores late answers and stops listening", async () => {
    const h = harness();
    const stop = h.poll();
    h.requests[0]!.resolve(answer());
    await settle();
    h.advance(IDLE_POLL_MS);
    stop();
    assert.equal(h.requests[1]!.signal.aborted, true);
    assert.equal(h.timers.size, 0);
    assert.equal(h.listeners(), 0);
    h.requests[1]!.resolve(answer({ revision: 5 }));
    await settle();
    assert.equal(h.state.activity?.revision, 1);
    assert.equal(h.state.stale, false);
  });

  it("starting again, as React's strict mode does, takes the next answer even when unchanged", async () => {
    const h = harness();
    const stop = h.poll();
    h.requests[0]!.resolve(answer());
    await settle();
    const first = h.state.activity;
    stop();
    h.poll();
    h.requests[1]!.resolve(answer());
    await settle();
    assert.deepEqual(h.state.activity, first);
    assert.notEqual(h.state.activity, first);
  });
});

describe("explore download starts", () => {
  it("asks the server once per title or episode while the first ask is in flight", async () => {
    const h = harness();
    void h.startDownload("dune", 2);
    void h.startDownload("dune", 2);
    assert.equal(h.downloadCalls.length, 1);
    assert.deepEqual(h.state.requests, { "dune:2": "starting" });
  });

  it("ignores an episode while the whole title is starting, but not the other way round", () => {
    const h = harness();
    void h.startDownload("dune");
    void h.startDownload("dune", 3);
    assert.equal(h.downloadCalls.length, 1);
    const g = harness();
    void g.startDownload("dune", 3);
    void g.startDownload("dune");
    assert.equal(g.downloadCalls.length, 2);
  });

  it("adds the new job to the queue at once, clears the request and asks for activity", async () => {
    const h = harness();
    h.poll();
    h.requests[0]!.resolve(answer(exploreQueue([job("old")])));
    await settle();
    const started = h.startDownload("dune");
    h.downloads[0]!.resolve(job("new"));
    await started;
    assert.deepEqual(h.state.activity?.explore_downloads?.queued.map((j) => j.id), ["old", "new"]);
    assert.deepEqual(h.state.requests, {});
    assert.equal(h.requests.length, 2);
    h.requests[1]!.resolve(answer(exploreQueue([job("old")])));
    await settle();
    assert.deepEqual(h.state.activity?.explore_downloads?.queued.map((j) => j.id), ["old"]);
  });

  it("puts a job that is already done in recent, and never lists a known job twice", async () => {
    const h = harness();
    h.poll();
    h.requests[0]!.resolve(answer(exploreQueue([job("a")])));
    await settle();
    const done = h.startDownload("x");
    h.downloads[0]!.resolve(job("d", "done"));
    await done;
    assert.deepEqual(h.state.activity?.explore_downloads?.recent.map((j) => j.id), ["d"]);
    const again = h.startDownload("y");
    h.downloads[1]!.resolve(job("a"));
    await again;
    assert.deepEqual(h.state.activity?.explore_downloads?.queued.map((j) => j.id), ["a"]);
  });

  it("leaves activity alone when nothing has been loaded yet", async () => {
    const h = harness();
    const started = h.startDownload("dune");
    h.downloads[0]!.resolve(job("new"));
    await started;
    assert.equal(h.state.activity, null);
  });

  it("marks a refused start failed and lets it be tried again", async () => {
    const h = harness();
    const first = h.startDownload("dune", 1);
    h.downloads[0]!.reject(new Error("no"));
    await first;
    assert.deepEqual(h.state.requests, { "dune:1": "failed" });
    void h.startDownload("dune", 1);
    assert.equal(h.downloadCalls.length, 2);
    assert.deepEqual(h.state.requests, { "dune:1": "starting" });
  });
});
