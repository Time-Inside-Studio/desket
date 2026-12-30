// @ts-nocheck — Legacy browser script or shared CommonJS module.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.DesketAppearancePlayback = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  function view(state, surface) {
    const session = surface === 'scene' ? state.sceneState : state.desktopAppearance;
    return session ? { ...state, settings: session.settings, renderPose: session.settings.pose } : state;
  }
  const events = (line) =>
    line?.appearanceEvents || line?.appearanceEvent?.events || (line?.appearanceEvent ? [line.appearanceEvent] : []);
  async function prepare(event, state, manifest, image, composition = globalThis.DesketComposition) {
    if (!event.changed) return null;
    const previews = [];
    const C = composition,
      rig = new C.Rig(manifest, image);
    try {
      if (event.transition)
        for (const step of event.transition.stages) {
          previews.push(
            step.cover
              ? { cover: true }
              : await prepare({ ...event, settings: step.settings, transition: null }, state, manifest, image, C),
          );
        }
      const target = { ...state, settings: event.settings, renderPose: event.settings.pose };
      const background = event.surface === 'scene' ? manifest.scenes?.[event.location] : null;
      await Promise.all([rig.update(target), background ? image(background.file) : null]);
      if (!rig.bundle || rig.bundle.fallback || rig.bundle.failed.length || rig.error) throw Error('搭配未完整加载');
      if (C.activeSubstate(target.appearanceEdits, event.settings) !== 'original' && !rig.bundle.edit)
        throw Error('搭配图层未完整加载');
      return { rig, background, previews };
    } catch (error) {
      rig.dispose();
      for (const p of previews) p?.rig?.dispose();
      throw error;
    }
  }
  class Client {
    constructor(options) {
      Object.assign(this, options);
      this.timeoutMs = options.timeoutMs ?? 8000;
      this.tasks = new Map();
      this.done = new Set();
      this.failed = new Set();
      this.busy = null;
      this.swap = null;
      this.run = null;
      this.trace = [];
    }
    note(event, phase, reason = '') {
      this.trace.push({
        time: Date.now(),
        id: event.id,
        sessionId: event.sessionId,
        epoch: event.epoch,
        revision: event.revision,
        phase,
        reason,
      });
      if (this.trace.length > 256) this.trace.shift();
    }
    bounded(promise, label) {
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(Error(label + ' timeout')), this.timeoutMs);
        Promise.resolve(promise).then(
          (v) => {
            clearTimeout(timer);
            resolve(v);
          },
          (e) => {
            clearTimeout(timer);
            reject(e);
          },
        );
      });
    }
    release(ready) {
      for (const p of ready?.previews || []) p?.rig?.dispose();
      ready?.rig?.dispose();
    }
    cancel(reason = 'cancelled') {
      if (this.run) {
        this.run.cancelled = true;
        this.run.reason = reason;
        this.run.abort?.();
        this.cancelStage?.(this.run);
      }
      this.preview?.(null);
    }
    finish() {
      if (this.run) {
        this.run.skip = true;
        this.finishStage?.(this.run);
      }
    }
    async dwell(run, ms) {
      if (run.skip) return;
      if (this.waitStage) return this.waitStage(run, ms);
      let remaining = ms,
        last = Date.now();
      while (remaining > 0 && !run.skip) {
        if (run.cancelled || !this.relevant(run.event)) throw Error('appearance cancelled');
        const now = Date.now();
        if (this.isActive(false)) remaining -= Math.min(60, now - last);
        last = now;
        await new Promise((r) => setTimeout(r, 20));
      }
    }
    session(state = this.getState()) {
      return this.surface === 'scene' ? state.sceneState : state.desktopAppearance;
    }
    relevant(event) {
      const s = this.session();
      return (
        !!event &&
        s?.id === event.sessionId &&
        s.epoch === event.epoch &&
        s.revision === event.revision &&
        !this.done.has(event.id)
      );
    }
    receive(line) {
      const s = this.session();
      for (const event of events(line)) {
        if (
          !event ||
          s?.id !== event.sessionId ||
          s.epoch !== event.epoch ||
          s.revision > event.revision ||
          this.tasks.has(event.id) ||
          this.done.has(event.id)
        )
          continue;
        const loading = Promise.resolve().then(() => this.load(event));
        const task = this.bounded(loading, 'appearance preload');
        task.catch(() => {
          task.expired = true;
        });
        loading.then(
          (ready) => {
            if (task.expired || !this.tasks.has(event.id)) this.release(ready);
          },
          () => {},
        );
        task.event = event;
        this.tasks.set(event.id, task);
      }
    }
    async preload(items) {
      this.receive({ appearanceEvents: items });
      try {
        await Promise.all(
          items.map((event) => {
            const task = this.tasks.get(event.id);
            if (!task) throw Error('stale appearance');
            return task;
          }),
        );
        return true;
      } catch {
        for (const event of items) {
          const task = this.tasks.get(event.id);
          this.tasks.delete(event.id);
          task?.then(
            (ready) => this.release(ready),
            () => {},
          );
        }
        return false;
      }
    }
    async apply(event, manual = false) {
      if (!this.relevant(event) || !this.isActive(manual)) return false;
      const run = { event, cancelled: false, skip: manual === true };
      this.run = run;
      this.note(event, 'started');
      try {
        const abort = new Promise((_, reject) => {
          run.abort = () => reject(Error(run.reason || 'appearance cancelled'));
        });
        abort.catch(() => {});
        const ready = await Promise.race([this.tasks.get(event.id), abort]);
        run.ready = ready;
        if (!this.relevant(event) || !this.isActive(manual)) return false;
        this.onRunning?.(true, event);
        if (event.transition && ready) {
          for (const step of ready.previews || []) {
            if (run.cancelled || !this.relevant(event)) throw Error('appearance cancelled');
            await this.preview?.(step);
            await this.dwell(run, event.transition.holdMs || 1200);
          }
        }
        if (run.cancelled || !this.relevant(event)) throw Error('appearance cancelled');
        this.swap = { event, ready };
        let result;
        try {
          result = await Promise.race([
            this.bounded(
              this.commit({ sessionId: event.sessionId, id: event.id, revision: event.revision }),
              'appearance commit',
            ),
            abort,
          ]);
        } catch (error) {
          if (!run.cancelled && this.status)
            result = await this.bounded(
              this.status({ sessionId: event.sessionId, id: event.id, revision: event.revision }),
              'appearance result',
            );
          if (!result?.ok) throw error;
        }
        if (result.ok) {
          this.done.add(event.id);
          this.tasks.delete(event.id);
          this.note(event, 'committed');
        } else {
          this.swap = null;
          throw Error('appearance commit rejected');
        }
        return result.ok;
      } catch (error) {
        this.swap = null;
        this.failed.add(event.id);
        this.tasks.delete(event.id);
        this.note(event, 'ended', run.reason || error.message);
        await this.bounded(this.discard({ sessionId: event.sessionId, id: event.id }), 'appearance discard').catch(
          () => {},
        );
        this.onError?.(error);
        return false;
      } finally {
        for (const p of run.ready?.previews || []) p?.rig?.dispose();
        if (!this.done.has(event.id)) run.ready?.rig?.dispose();
        if (this.run === run) this.run = null;
        this.preview?.(null);
        this.onRunning?.(false, event);
      }
    }
    advance(line, offset, manual = false) {
      if (this.busy) {
        // Failure stops the rest of the same plan. A newly accepted session/epoch
        // owns an independent plan and must not inherit the cancelled run's result.
        const previous = this.busyEvents || [],
          incoming = events(line);
        const independent =
          incoming.length &&
          previous.length &&
          incoming.every((e) => previous.every((p) => e.sessionId !== p.sessionId || e.epoch !== p.epoch));
        return this.busy.then((ok) => (ok === false && !independent ? false : this.advance(line, offset, manual)));
      }
      const due = events(line).filter((event) => !this.done.has(event.id) && offset >= event.offset);
      if (!due.length) return null;
      if (due.some((event) => this.failed.has(event.id))) return false;
      if (!this.isActive(manual)) return null;
      this.receive(line);
      this.busyEvents = due;
      this.busy = (async () => {
        for (const event of due) if (!this.relevant(event) || !(await this.apply(event, manual))) return false;
        return true;
      })().finally(() => {
        this.busy = null;
        this.busyEvents = null;
      });
      return this.busy;
    }
    take(state) {
      const s = this.session(state),
        swap = this.swap;
      if (
        swap &&
        s?.id === swap.event.sessionId &&
        s.epoch === swap.event.epoch &&
        s.revision === swap.event.revision + 1
      ) {
        this.swap = null;
        return swap.ready;
      }
      return null;
    }
    update(state) {
      const s = this.session(state);
      if (
        this.run &&
        (!s ||
          s.id !== this.run.event.sessionId ||
          s.epoch !== this.run.event.epoch ||
          s.revision > this.run.event.revision + 1)
      )
        this.cancel('stale-session');
      for (const [id, task] of this.tasks)
        if (!s || task.event.sessionId !== s.id || task.event.epoch !== s.epoch || task.event.revision < s.revision) {
          this.tasks.delete(id);
          if (this.run?.event.id !== id && this.swap?.event.id !== id)
            task.then(
              (ready) => this.release(ready),
              () => {},
            );
        }
      if (this.lastId !== s?.id || this.lastEpoch !== s?.epoch) {
        this.swap = null;
        this.done.clear();
        this.failed.clear();
      }
      this.lastId = s?.id;
      this.lastEpoch = s?.epoch;
      while (this.done.size > 128) this.done.delete(this.done.values().next().value);
    }
  }
  function controls(client, render) {
    const actions = { finish: () => client.finish(), cancel: () => client.cancel('user-cancel') };
    return (running) => render({ running, ...actions });
  }
  return { view, prepare, Client, events, controls };
});
