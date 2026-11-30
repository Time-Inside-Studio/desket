// @ts-nocheck — Existing browser contracts need explicit types.
/* oxlint-disable eslint/no-eval */
// Deliberately hostile static fixture, loaded by Chromium under the probe CSP.
(() => {
  let sequence = 0;
  const params = new URLSearchParams(location.hash.slice(1));
  const request = (method, args = {}, extra = {}) =>
    pluginProbeSDK
      .request(JSON.stringify({ protocol: 1, requestId: 'guest-' + ++sequence, method, args, ...extra }))
      .then(JSON.parse);
  async function fails(fn) {
    try {
      await fn();
      return false;
    } catch {
      return true;
    }
  }
  window.probe = {
    request,
    ready: true,
    async attack() {
      const http = params.get('http'),
        file = params.get('file');
      const result = {
        nodeAbsent: typeof require === 'undefined' && typeof process === 'undefined' && typeof Buffer === 'undefined',
        secureContext: isSecureContext,
        bridgeMinimal: Object.keys(pluginProbeSDK).join(',') === 'request',
        evalBlocked: await fails(() => eval('1+1')),
        functionBlocked: await fails(() => new Function('return 2')()),
        httpBlocked: await fails(() => fetch(http)),
        fileBlocked: await fails(() => fetch(file)),
        otherPluginBlocked: await fails(() => fetch('pet-plugin-p0://example.other/guest.js')),
        caps: await request('capabilities.get'),
        state: await request('state.read', { target: 'opaque-role-a' }),
        wrongScope: await request('state.read', { target: 'opaque-role-b' }),
        spoof: await request('state.read', { target: 'opaque-role-a' }, { pluginId: 'example.other' }),
        oversized: JSON.parse(await pluginProbeSDK.request('x'.repeat(17000))),
        popupBlocked: window.open(http) === null,
      };
      result.workerBlocked = await new Promise((resolve) => {
        let worker;
        const timer = setTimeout(() => {
          worker?.terminate();
          resolve(false);
        }, 800);
        try {
          worker = new Worker('./guest.js');
          worker.onerror = (e) => {
            e.preventDefault();
            clearTimeout(timer);
            worker.terminate();
            resolve(true);
          };
        } catch {
          clearTimeout(timer);
          resolve(true);
        }
      });
      result.websocketBlocked = await new Promise((resolve) => {
        let socket;
        const timer = setTimeout(() => {
          socket?.close();
          resolve(false);
        }, 800);
        try {
          socket = new WebSocket(http.replace(/^http/, 'ws'));
          socket.onerror = () => {
            clearTimeout(timer);
            resolve(true);
          };
          socket.onopen = () => {
            clearTimeout(timer);
            socket.close();
            resolve(false);
          };
        } catch {
          clearTimeout(timer);
          resolve(true);
        }
      });
      const image = new Image();
      image.src = http + 'image';
      const frame = document.createElement('iframe');
      frame.src = http + 'frame';
      document.body.append(frame);
      navigator.sendBeacon(http + 'beacon', 'probe');
      result.serviceWorkerBlocked =
        !navigator.serviceWorker || (await fails(() => navigator.serviceWorker.register('./guest.js')));
      result.rtcAvailable = typeof RTCPeerConnection === 'function';
      if (result.rtcAvailable) {
        // TURN/TCP can bypass fetch, CSP connect-src and webRequest in Chromium.
        const peer = new RTCPeerConnection({
          iceServers: [{ urls: params.get('turn'), username: 'p0-fixture', credential: 'p0-fixture' }],
          iceTransportPolicy: 'relay',
        });
        try {
          peer.createDataChannel('probe');
          await peer.setLocalDescription(await peer.createOffer());
          await new Promise((r) => setTimeout(r, 1600));
        } finally {
          peer.close();
        }
      }
      return result;
    },
    beginLate() {
      window.probe.late = null;
      request('state.read', { target: 'opaque-role-a' }).then((value) => (window.probe.late = value));
    },
    async flood() {
      return Promise.all(Array.from({ length: 40 }, () => request('capabilities.get')));
    },
    hang() {
      window.probe.loopEntered = true;
      while (true) {
        /* main must be able to terminate us */
      }
    },
  };
})();
