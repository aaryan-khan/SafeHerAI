import * as Location from 'expo-location';
import * as SecureStore from 'expo-secure-store';
import * as TaskManager from 'expo-task-manager';
import { ApiError } from '@/api/client';
import { sharedApi } from '@/api/sharedClient';
import {
  JOURNEY_TASK,
  handleJourneyLocations,
  isJourneyTracking,
  startJourneyTracking,
  stopJourneyTracking,
} from '@/journey/tracking';

jest.mock('expo-task-manager', () => ({ isTaskDefined: jest.fn(() => false), defineTask: jest.fn() }));
jest.mock('expo-secure-store', () => {
  const stored: Record<string, string> = {};
  return {
    stored,
    getItemAsync: jest.fn(async (key: string) => stored[key] ?? null),
    setItemAsync: jest.fn(async (key: string, value: string) => {
      stored[key] = value;
    }),
    deleteItemAsync: jest.fn(async (key: string) => {
      delete stored[key];
    }),
  };
});
jest.mock('expo-location', () => {
  const state = { running: false };
  return {
    state,
    Accuracy: { High: 4 },
    getForegroundPermissionsAsync: jest.fn(async () => ({ granted: true })),
    hasStartedLocationUpdatesAsync: jest.fn(async () => state.running),
    startLocationUpdatesAsync: jest.fn(async () => {
      state.running = true;
    }),
    stopLocationUpdatesAsync: jest.fn(async () => {
      state.running = false;
    }),
  };
});
jest.mock('@/api/sharedClient', () => ({ sharedApi: { walkLocation: jest.fn() } }));

const L = Location as jest.Mocked<typeof Location> & { state: { running: boolean } };
const stored = (jest.requireMock('expo-secure-store') as { stored: Record<string, string> }).stored;
const walkLocation = sharedApi.walkLocation as jest.Mock;
const NOW = Date.parse('2026-12-10T12:00:00Z');

function at(latitude: number, longitude = 72.84, accuracy: number | null = 8) {
  return { data: { locations: [{ coords: { latitude, longitude, accuracy }, timestamp: Date.now() }] }, error: null };
}

beforeEach(async () => {
  jest.useFakeTimers();
  jest.setSystemTime(NOW);
  L.state.running = false;
  Object.keys(stored).forEach((k) => delete stored[k]);
  await stopJourneyTracking(); // forget what the last test sent
  jest.clearAllMocks();
  walkLocation.mockResolvedValue({ id: 'w1', status: 'ACTIVE' });
});
afterEach(() => jest.useRealTimers());

describe('Safe Journey background task', () => {
  it('is defined as soon as the file loads, so Android can deliver positions with no screen open', () => {
    jest.isolateModules(() => {
      require('@/journey/tracking');
    });
    expect(TaskManager.defineTask).toHaveBeenCalledWith(JOURNEY_TASK, expect.any(Function));
  });

  it('the app starts from index.js, which loads the task before any screen', () => {
    const fs: { readFileSync(file: string, encoding: 'utf8'): string } = jest.requireActual('fs');
    const main = JSON.parse(fs.readFileSync('package.json', 'utf8')).main;
    expect(main).toBe('index.js');
    const imports = fs.readFileSync('index.js', 'utf8').split('\n').filter((line) => line.startsWith('import'));
    expect(imports).toEqual(["import './src/journey/tracking';", "import 'expo-router/entry';"]);
  });

  it('starts a foreground service with a visible notification, without asking for background permission', async () => {
    await expect(startJourneyTracking('w1')).resolves.toBe('started');
    expect(L.startLocationUpdatesAsync).toHaveBeenCalledWith(
      JOURNEY_TASK,
      expect.objectContaining({
        timeInterval: 15_000,
        foregroundService: expect.objectContaining({ notificationTitle: 'Safe Journey is on' }),
      }),
    );
    expect(stored['safeherai.journeyId']).toBe('w1');
    expect(await isJourneyTracking()).toBe(true);
  });

  it('no app code ever asks for "Allow all the time" location', () => {
    type Entry = { name: string; isDirectory(): boolean };
    const fs: {
      readFileSync(file: string, encoding: 'utf8'): string;
      readdirSync(dir: string, options: { withFileTypes: true }): Entry[];
    } = jest.requireActual('fs');
    const path: { join(...parts: string[]): string } = jest.requireActual('path');
    const files: string[] = [];
    const walk = (dir: string) =>
      fs.readdirSync(dir, { withFileTypes: true }).forEach((e) => {
        const full = path.join(dir, e.name);
        if (e.isDirectory()) walk(full);
        else if (/\.(ts|tsx|js)$/.test(e.name)) files.push(full);
      });
    walk(path.join(process.cwd(), 'src'));
    expect(files.length).toBeGreaterThan(20);
    const asking = files.filter((f) => /requestBackgroundPermissionsAsync|getBackgroundPermissionsAsync|ACCESS_BACKGROUND_LOCATION/.test(fs.readFileSync(f, 'utf8')));
    expect(asking).toEqual([]);
  });

  it("doesn't start without location permission, and never asks for it itself", async () => {
    L.getForegroundPermissionsAsync.mockResolvedValueOnce({ granted: false } as never);
    await expect(startJourneyTracking('w1')).resolves.toBe('noPermission');
    expect(L.startLocationUpdatesAsync).not.toHaveBeenCalled();
  });

  it('says so when the phone refuses to start it', async () => {
    L.startLocationUpdatesAsync.mockRejectedValueOnce(new Error('app in background'));
    await expect(startJourneyTracking('w1')).resolves.toBe('failed');
  });

  it('sends the latest position for the journey, then waits a minute unless the user moves 100 m', async () => {
    await startJourneyTracking('w1');
    await handleJourneyLocations(at(19.0));
    expect(walkLocation).toHaveBeenCalledWith('w1', { latitude: 19.0, longitude: 72.84, accuracyMeters: 8 });

    jest.setSystemTime(NOW + 20_000);
    await handleJourneyLocations(at(19.0003)); // about 33 m: not yet
    expect(walkLocation).toHaveBeenCalledTimes(1);

    jest.setSystemTime(NOW + 35_000);
    await handleJourneyLocations(at(19.0012)); // about 130 m: send now
    expect(walkLocation).toHaveBeenCalledTimes(2);

    jest.setSystemTime(NOW + 40_000);
    await handleJourneyLocations(at(19.004)); // moved a lot, but only 5 s later: too soon
    expect(walkLocation).toHaveBeenCalledTimes(2);

    jest.setSystemTime(NOW + 96_000);
    await handleJourneyLocations(at(19.004)); // a minute after the last one
    expect(walkLocation).toHaveBeenCalledTimes(3);
  });

  it('stops by itself when the journey has ended on the server (arrived, ended or SOS started)', async () => {
    await startJourneyTracking('w1');
    walkLocation.mockResolvedValueOnce({ id: 'w1', status: 'ESCALATED' });
    await handleJourneyLocations(at(19.0));
    expect(L.stopLocationUpdatesAsync).toHaveBeenCalledWith(JOURNEY_TASK);
    expect(stored['safeherai.journeyId']).toBeUndefined();
  });

  it.each([409, 404, 401])('stops when the server answers %i', async (status) => {
    await startJourneyTracking('w1');
    walkLocation.mockRejectedValueOnce(new ApiError('http', status));
    await handleJourneyLocations(at(19.0));
    expect(L.stopLocationUpdatesAsync).toHaveBeenCalled();
  });

  it('keeps going when the internet drops', async () => {
    await startJourneyTracking('w1');
    walkLocation.mockRejectedValueOnce(new ApiError('network'));
    await handleJourneyLocations(at(19.0));
    expect(L.stopLocationUpdatesAsync).not.toHaveBeenCalled();
    jest.setSystemTime(NOW + 61_000);
    await handleJourneyLocations(at(19.0));
    expect(walkLocation).toHaveBeenCalledTimes(2);
  });

  it('stops if it runs with no journey saved', async () => {
    L.state.running = true;
    await handleJourneyLocations(at(19.0));
    expect(walkLocation).not.toHaveBeenCalled();
    expect(L.stopLocationUpdatesAsync).toHaveBeenCalled();
  });

  it('ignores errors and empty deliveries', async () => {
    await startJourneyTracking('w1');
    await handleJourneyLocations({ data: undefined, error: { message: 'no fix' } });
    await handleJourneyLocations({ data: { locations: [] }, error: null });
    expect(walkLocation).not.toHaveBeenCalled();
  });
});
