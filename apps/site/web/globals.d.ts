import type mapboxgl from 'mapbox-gl';
import type { Stats } from './stats';

declare global {
  interface Window {
    /** Usage statistics, set by stats.ts on every page. */
    nrStats?: Stats;
    /** Mapbox GL JS, loaded on the map page from /vendor/mapbox-gl.js (copied there by build.mjs). */
    mapboxgl?: typeof mapboxgl;
    /** Older Safari and IE's Do Not Track. */
    doNotTrack?: string;
  }
  interface Navigator {
    /** Global Privacy Control (globalprivacycontrol.org); not in TypeScript's DOM types yet. */
    globalPrivacyControl?: boolean;
  }
}
