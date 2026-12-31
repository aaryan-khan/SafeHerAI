/**
 * Guards for release builds. The privacy policy, the Play Data safety answers and docs/security-notes.md
 * rely on these staying true. If one of these tests fails, update those documents BEFORE changing the test.
 */
// Jest runs tests in Node, but the app's TypeScript setup has no Node types, so these are typed by hand.
type Entry = { name: string; isDirectory(): boolean };
const fs: {
  readFileSync(file: string, encoding: 'utf8'): string;
  readdirSync(dir: string, options: { withFileTypes: true }): Entry[];
} = require('fs');
const path: { join(...parts: string[]): string; relative(from: string, to: string): string } = require('path');
declare const __dirname: string;

const root = path.join(__dirname, '..');
const readJson = (file: string) => JSON.parse(fs.readFileSync(path.join(root, file), 'utf8'));

const app = readJson('app.json').expo;
const eas = readJson('eas.json');
const pkg = readJson('package.json');

function sourceFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(full);
    return /\.(ts|tsx|js|jsx)$/.test(entry.name) ? [full] : [];
  });
}

describe('Android permissions', () => {
  const permissions: string[] = app.android.permissions;
  const blocked: string[] = app.android.blockedPermissions;

  it('asks only for "while using the app" location, never "all the time"', () => {
    expect(permissions).toEqual([
      'android.permission.ACCESS_COARSE_LOCATION',
      'android.permission.ACCESS_FINE_LOCATION',
    ]);
    const location = app.plugins.find((p: unknown) => Array.isArray(p) && p[0] === 'expo-location')[1];
    expect(location.isAndroidBackgroundLocationEnabled).toBe(false);
    expect(location.locationAlwaysPermission).toBe(false);
    expect(location.locationAlwaysAndWhenInUsePermission).toBe(false);
  });

  it('allows a visible foreground service for Safe Journey, and removes background location even if a library adds it', () => {
    // The foreground service runs only during a journey the user starts, with a notification showing.
    // It needs FOREGROUND_SERVICE_LOCATION, which this switch adds; it does NOT need ACCESS_BACKGROUND_LOCATION.
    const location = app.plugins.find((p: unknown) => Array.isArray(p) && p[0] === 'expo-location')[1];
    expect(location.isAndroidForegroundServiceEnabled).toBe(true);
    expect(blocked).toContain('android.permission.ACCESS_BACKGROUND_LOCATION');
    expect(location.locationWhenInUsePermission).toMatch(/notification/);
    expect(location.locationWhenInUsePermission).not.toMatch(/never tracked in the background/);
  });

  it('removes storage and draw-over-other-apps permissions that Expo adds by default', () => {
    expect(blocked).toEqual(
      expect.arrayContaining([
        'android.permission.READ_EXTERNAL_STORAGE',
        'android.permission.WRITE_EXTERNAL_STORAGE',
        'android.permission.SYSTEM_ALERT_WINDOW',
      ]),
    );
  });

  it('never asks for contacts, SMS, camera, microphone or background location', () => {
    const forbidden = /CONTACTS|SMS|CAMERA|RECORD_AUDIO|BACKGROUND_LOCATION/;
    expect(permissions.filter((p) => forbidden.test(p))).toEqual([]);
  });
});

describe('development and release apps', () => {
  const variant: (input: { config: typeof app }) => typeof app = require('../app.config.js');
  const ORIGINAL = process.env.APP_VARIANT;
  afterEach(() => {
    if (ORIGINAL === undefined) delete process.env.APP_VARIANT;
    else process.env.APP_VARIANT = ORIGINAL;
  });

  it('builds the real app from app.json unchanged', () => {
    delete process.env.APP_VARIANT;
    const config = variant({ config: app });
    expect(config).toEqual(app);
    expect(config.android.package).toBe('com.aaryankhan.safeherai');
    expect(config.name).toBe('SafeHerAI');
  });

  it('gives the development build its own name, package and link scheme, so both can be installed', () => {
    process.env.APP_VARIANT = 'development';
    const config = variant({ config: app });
    expect(config.name).toBe('SafeHerAI Dev');
    expect(config.android.package).toBe('com.aaryankhan.safeherai.dev');
    expect(config.scheme).toBe('safeherai-dev');
    // Same permissions and plugins as the real app.
    expect(config.android.permissions).toEqual(app.android.permissions);
    expect(config.android.blockedPermissions).toEqual(app.android.blockedPermissions);
    expect(config.plugins).toEqual(app.plugins);
  });

  it('sets APP_VARIANT for the development profile only', () => {
    expect(eas.build.development.env.APP_VARIANT).toBe('development');
    expect(eas.build.preview.env?.APP_VARIANT).toBeUndefined();
    expect(eas.build.production.env?.APP_VARIANT).toBeUndefined();
  });
});

describe('EAS build profiles', () => {
  const profiles = eas.build as Record<string, { env?: Record<string, string>; developmentClient?: boolean }>;

  it('has development, preview and production profiles', () => {
    expect(Object.keys(profiles)).toEqual(expect.arrayContaining(['development', 'preview', 'production']));
    expect(profiles.preview.developmentClient).toBeFalsy();
    expect(profiles.production.developmentClient).toBeFalsy();
    expect(eas.build.production.android.buildType).toBe('app-bundle');
  });

  it('keeps secrets and plain-http addresses out of eas.json', () => {
    for (const [name, profile] of Object.entries(profiles)) {
      const env = profile.env ?? {};
      for (const [key, value] of Object.entries(env)) {
        expect({ profile: name, key, secretLooking: /KEY|TOKEN|SECRET|PASSWORD/i.test(key) }).toEqual({
          profile: name,
          key,
          secretLooking: false,
        });
        expect({ profile: name, key, plainHttp: /^http:\/\//i.test(value) }).toEqual({
          profile: name,
          key,
          plainHttp: false,
        });
      }
    }
  });
});

describe('what the app contains', () => {
  const files = sourceFiles(path.join(root, 'src'));

  it('never parses SVG text (see docs/security-notes.md: domutils and css-what)', () => {
    const svgText = /\b(SvgXml|SvgCss|SvgCssUri|SvgUri|SvgFromXml|SvgFromUri|SvgWithCss|SvgWithCssUri|LocalSvg)\b/;
    const offenders = files.filter((file) => svgText.test(fs.readFileSync(file, 'utf8')));
    expect(offenders.map((f) => path.relative(root, f))).toEqual([]);
  });

  it('has no analytics, crash-reporting, ads or contacts libraries (see docs/play-data-safety.md)', () => {
    const deps = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies });
    const tracking =
      /firebase|analytics|sentry|bugsnag|crashlytics|amplitude|mixpanel|segment|appsflyer|branch|admob|ads|expo-contacts|expo-sms|tracking-transparency/i;
    expect(deps.filter((d) => tracking.test(d))).toEqual([]);
  });
});
