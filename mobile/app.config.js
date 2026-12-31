/**
 * One project, two Android apps:
 * - "SafeHerAI" (preview and production builds), package com.aaryankhan.safeherai
 * - "SafeHerAI Dev" (the development build), package com.aaryankhan.safeherai.dev
 * Different packages mean both can be installed on the same phone, so installing a preview build no
 * longer replaces the development build. eas.json sets APP_VARIANT=development for the development
 * profile only. Everything else comes from app.json unchanged.
 */
module.exports = ({ config }) => {
  if (process.env.APP_VARIANT !== 'development') {
    return config;
  }
  return {
    ...config,
    name: 'SafeHerAI Dev',
    // Its own link scheme, so Android never has to ask which of the two apps should open a link.
    scheme: 'safeherai-dev',
    android: { ...config.android, package: 'com.aaryankhan.safeherai.dev' },
  };
};
