// Phase 0 background check. Android runs this through WorkManager about every 15 minutes
// while the app is closed. It only records when it ran and the phone's state, so we can see
// how often the job really fires, with and without battery saver. It makes no network calls
// and never sees the data token (that stays in the phone's keystore).
const KEY = 'phase0.runs';
const MAX_RUNS = 3000;

function readRuns() {
  try {
    const stored = CapacitorKV.get(KEY);
    const parsed = stored && stored.value ? JSON.parse(stored.value) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

addEventListener('checkIn', (resolve, reject) => {
  try {
    const runs = readRuns();
    const battery = CapacitorDevice.getBatteryStatus();
    const network = CapacitorDevice.getNetworkStatus();
    runs.push({
      at: Date.now(),
      batteryLevel: battery ? battery.batteryLevel : null,
      charging: battery ? battery.isCharging : null,
      connected: network ? network.connected : null,
      connectionType: network ? network.connectionType : null,
    });
    CapacitorKV.set(KEY, JSON.stringify(runs.slice(-MAX_RUNS)));
    resolve();
  } catch (err) {
    reject(err);
  }
});

// Called by the app (while open) to read the runs recorded so far.
addEventListener('readRuns', (resolve) => {
  resolve({ runs: readRuns() });
});
