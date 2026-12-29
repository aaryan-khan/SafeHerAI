# Security notes: open dependency alerts

Last reviewed: 29 December 2026 (Milestone 11). Review again at every Expo SDK upgrade, or when GitHub
reports a new alert.

**Never run `npm audit fix --force` in `mobile/`.** For the alerts below, npm suggests *downgrading* to
react-native-svg 10 and Expo 52, which would break the app.

## Summary

| Package | Severity | Comes from | Ships in the app? | Decision |
|---|---|---|---|---|
| `domutils` < 4.1.0 | High, moderate | `react-native-svg` → `css-select` 5 | Yes, but its code never runs | Dismissed: vulnerable code not used |
| `css-what` < 8.1.0 | Moderate (3) | `react-native-svg` → `css-select` 5 | Yes, but its code never runs | Dismissed: vulnerable code not used |
| `minimatch` < 11.0.8 | Moderate (2) | Expo CLI, Jest | No (development tools) | Dismissed: tolerable risk |
| `glob` < 14.0.6 | Moderate (2) | Expo CLI, Jest | No (development tools) | Dismissed: tolerable risk |
| `node-forge` < 1.6.0 | High, low (2) | Expo CLI (code signing) | No (development tools) | **Fixed**: updated to 1.6.0 |
| `parse5` < 8.1.1 | High (npm audit only, no GitHub alert yet) | Jest's jsdom test setup | No (test tools) | Accepted: tolerable risk |

## domutils and css-what

**What the advisories are about:** very deeply nested or crafted SVG/CSS text making the parser use too
much CPU or overflow the call stack, plus one where crafted selectors are passed through unchanged.

**Why SafeHerAI is not affected:**
- `react-native-svg` only uses `css-select` (and through it `domutils` and `css-what`) when it parses SVG
  **text**: `SvgXml`, `SvgCss`, `SvgCssUri`, `SvgUri`, `SvgFromXml`, `SvgFromUri` and `LocalSvg`.
- SafeHerAI only draws its logo from built-in shapes (`Svg`, `Path`, `LinearGradient`, `Stop` in
  `mobile/src/ui/Logo.tsx`). It never parses SVG text, from users or from the internet.
- The test `mobile/__tests__/releaseConfig.test.ts` **fails** if any of those SVG-text components is
  imported anywhere in `mobile/src`, so this stays true.

**Why it isn't fixed yet:** the fixed versions come with `css-select` 7, which is a different module type
(ES modules only). Even the newest `react-native-svg` (15.16.2) still asks for `css-select` 5, so the fix has
to come from its maintainers. Forcing version 7 risks breaking the logo or the app's start-up, for no real
security gain.

**When to act:**
- When a `react-native-svg` release depends on `css-select` 7 or newer, update to it.
- If SafeHerAI ever needs to show SVG text (for example, icons downloaded from a server), this decision
  must be revisited **before** that change is merged.

Check with:
```bash
cd mobile
npm ls domutils css-what
npm view react-native-svg@latest dependencies
```

## minimatch and glob

**What the advisories are about:** crafted file patterns using too much CPU, `escape()` matching slightly
the wrong files, and a cancelled file search continuing to run.

**Why the risk is tolerable:**
- They come only from development tools: the Expo command-line tools and Jest.
- They only search **your own project folder**, with patterns written in the project, on your Mac or in CI.
- They are not part of the app on phones and not part of the backend.

**When to act:** these go away when Expo and Jest release updates. Run `npx expo install --check` at each
Expo upgrade, and `npm update` for Jest.

## node-forge (fixed)

Reported 29 December 2026. Used only by the Expo command-line tools to sign development updates on your
Mac. Fixed with `npm update node-forge`, which stays inside the version range Expo asks for (`^1.4.0`).
All app tests pass and the Android bundle builds with 1.6.0.

## parse5 (accepted)

**What the advisory is about:** crafted HTML text making the parser use too much CPU.

**Why the risk is tolerable:** it comes only from `jsdom` in Jest's test setup (through `jest-expo`). It
parses only HTML written in our own tests, on your Mac or in CI, and never reaches phones or the backend.
The fix is in parse5 8, which jsdom 26 doesn't accept yet.

**When to act:** it goes away when `jest-expo` moves to a jsdom release that uses parse5 8. If GitHub
opens an alert for it, dismiss it as "Risk is tolerable" with a link to this file.

## How the alerts were dismissed

The GitHub alerts were dismissed with a short reason and a link to this file, so the decision can be
traced. A dismissed alert comes back as a **new** alert if a new advisory is published for the package.
