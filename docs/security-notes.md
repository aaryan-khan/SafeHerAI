# Security notes: open dependency alerts

Last reviewed: 28 December 2026 (Milestone 11). Review again at every Expo SDK upgrade, or when GitHub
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

## How the alerts were dismissed

The GitHub alerts were dismissed with a short reason and a link to this file, so the decision can be
traced. A dismissed alert comes back as a **new** alert if a new advisory is published for the package.
