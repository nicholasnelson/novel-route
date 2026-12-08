// Web map: every street library from the API's snapshot, the visitor's position (only if they
// ask), and the nearest libraries. No visit log, walks or accounts: that's the app.
// The position never leaves the browser; distances are worked out here.
(function () {
  'use strict';

  var API = 'https://api.novelroute.app';
  var NEAREST_COUNT = 10;
  /** The whole of Australia, for a first visit with no position yet. */
  var AUSTRALIA = [[112.5, -44.0], [154.0, -10.0]];
  var LOCATED_ZOOM = 14;

  var $ = function (id) { return document.getElementById(id); };
  var statusEl = $('status');
  var listEl = $('nearest');
  var locateRow = $('locate-row');

  var reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  /** Animation length, or none for people who've asked their system for less motion. */
  function ms(duration) { return reduceMotion ? 0 : duration; }

  var dark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
  var token = (document.querySelector('meta[name="mapbox-token"]') || {}).content || '';

  /** @type {{id: string, title: string, lat: number, lng: number, permalink: string | null}[]} */
  var libraries = [];
  var userPosition = null; // { lat, lng } once the visitor shares it
  var map = null;
  var geolocate = null;

  /** Usage statistics (stats.js), when it's loaded and allowed. */
  function stat(name, props) { if (window.nrStats) window.nrStats.track(name, props); }

  function setStatus(text) {
    statusEl.textContent = text;
    statusEl.hidden = !text;
  }

  // --- Distances (as the app: packages/shared and apps/mobile/src/geo/bearing.ts).
  function distanceMeters(aLat, aLng, bLat, bLng) {
    var R = 6371000;
    var toRad = Math.PI / 180;
    var dLat = (bLat - aLat) * toRad;
    var dLng = (bLng - aLng) * toRad;
    var h = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(aLat * toRad) * Math.cos(bLat * toRad) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
  }

  function formatDistance(meters) {
    if (meters < 1000) return Math.max(10, Math.round(meters / 10) * 10) + ' m';
    var km = meters / 1000;
    return km < 9.95 ? km.toFixed(1) + ' km' : Math.round(km) + ' km';
  }

  function directionsUrl(lib) {
    return 'https://www.google.com/maps/dir/?api=1&travelmode=walking&destination=' +
      encodeURIComponent(lib.lat.toFixed(6) + ',' + lib.lng.toFixed(6));
  }

  // --- Library data: GET /v1/snapshot rows are [id, title, latitude, longitude, excerpt, permalink, removed].
  function loadLibraries() {
    setStatus('Loading libraries…');
    return fetch(API + '/v1/snapshot')
      .then(function (res) {
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.json();
      })
      .then(function (snapshot) {
        libraries = [];
        snapshot.libraries.forEach(function (row) {
          if (row[6]) return; // gone from Street Library
          var lat = Number(row[2]);
          var lng = Number(row[3]);
          if (!isFinite(lat) || !isFinite(lng)) return;
          var permalink = typeof row[5] === 'string' && /^https:\/\/streetlibrary\.org\.au\//.test(row[5]) ? row[5] : null;
          libraries.push({ id: String(row[0]), title: String(row[1] || 'Street library'), lat: lat, lng: lng, permalink: permalink });
        });
      });
  }

  function toGeoJson() {
    return {
      type: 'FeatureCollection',
      features: libraries.map(function (lib, index) {
        return { type: 'Feature', id: index, geometry: { type: 'Point', coordinates: [lib.lng, lib.lat] }, properties: { index: index } };
      }),
    };
  }

  // --- Nearest list: to the visitor once located, otherwise to the middle of the map.
  function nearestTo(lat, lng) {
    return libraries
      .map(function (lib) { return { lib: lib, d: distanceMeters(lat, lng, lib.lat, lib.lng) }; })
      .sort(function (a, b) { return a.d - b.d; })
      .slice(0, NEAREST_COUNT);
  }

  function renderNearest() {
    if (!libraries.length || !map) return;
    var from = userPosition;
    var heading = $('panel-title');
    if (from) {
      heading.textContent = 'Street libraries near you';
    } else {
      var centre = map.getCenter();
      from = { lat: centre.lat, lng: centre.lng };
      // Zoomed right out, "nearest to the middle of the map" means nothing.
      if (map.getZoom() < 9) {
        heading.textContent = 'Street libraries near you';
        listEl.hidden = true;
        setStatus(libraries.length.toLocaleString('en-AU') + ' libraries on the map. Zoom in, or share your location to see the nearest.');
        return;
      }
      heading.textContent = 'Street libraries in this area';
    }
    setStatus('');
    listEl.textContent = '';
    nearestTo(from.lat, from.lng).forEach(function (item) {
      var li = document.createElement('li');
      var button = document.createElement('button');
      button.type = 'button';
      button.className = 'nearest-item';
      var name = document.createElement('span');
      name.className = 'nearest-name';
      name.textContent = item.lib.title;
      var dist = document.createElement('span');
      dist.className = 'nearest-distance';
      dist.textContent = formatDistance(item.d);
      button.setAttribute('aria-label', item.lib.title + ', ' + formatDistance(item.d) + ' away');
      button.appendChild(name);
      button.appendChild(dist);
      button.addEventListener('click', function () { showLibrary(item.lib); });
      li.appendChild(button);
      listEl.appendChild(li);
    });
    listEl.hidden = false;
  }

  // --- Library popup: built from DOM nodes, so a title can't inject markup.
  var popup = null;

  function popupContent(lib) {
    var root = document.createElement('div');
    root.className = 'lib-popup';
    var title = document.createElement('h2');
    title.textContent = lib.title;
    root.appendChild(title);
    if (userPosition) {
      var dist = document.createElement('p');
      dist.className = 'lib-distance';
      dist.textContent = formatDistance(distanceMeters(userPosition.lat, userPosition.lng, lib.lat, lib.lng)) + ' away';
      root.appendChild(dist);
    }
    var links = document.createElement('p');
    links.className = 'lib-links';
    var directions = document.createElement('a');
    directions.href = directionsUrl(lib);
    directions.target = '_blank';
    directions.rel = 'noopener';
    directions.className = 'button';
    directions.textContent = 'Directions';
    directions.addEventListener('click', function () { stat('web_directions'); });
    links.appendChild(directions);
    if (lib.permalink) {
      var page = document.createElement('a');
      page.href = lib.permalink;
      page.target = '_blank';
      page.rel = 'noopener';
      page.className = 'button secondary';
      page.textContent = 'Street Library page';
      page.addEventListener('click', function () { stat('web_street_library_page'); });
      links.appendChild(page);
    }
    root.appendChild(links);
    return root;
  }

  function openPopup(lib, focus) {
    if (popup) popup.remove();
    // From the list, focus moves into the popup so keyboard and screen reader users land on it.
    popup = new mapboxgl.Popup({ offset: [0, -30], maxWidth: '300px', focusAfterOpen: !!focus })
      .setLngLat([lib.lng, lib.lat])
      .setDOMContent(popupContent(lib))
      .addTo(map);
  }

  function showLibrary(lib) {
    map.easeTo({ center: [lib.lng, lib.lat], zoom: Math.max(map.getZoom(), 16), duration: ms(600) });
    openPopup(lib, true);
    stat('web_library_opened', { from: 'list' });
    // On a phone the panel covers the lower part of the map: fold it so the popup shows.
    if (window.matchMedia('(max-width: 720px)').matches) setPanelOpen(false);
  }

  // --- Panel fold (phones).
  function setPanelOpen(open) {
    $('panel').classList.toggle('folded', !open);
    $('panel-toggle').setAttribute('aria-expanded', String(open));
    $('panel-toggle').textContent = open ? 'Hide' : 'Show';
    if (map) map.resize(); // on phones the map grows into the panel's space
  }
  $('panel-toggle').addEventListener('click', function () {
    setPanelOpen($('panel').classList.contains('folded'));
  });

  // --- Map.
  function loadImage(name, url) {
    return new Promise(function (resolve, reject) {
      map.loadImage(url, function (err, image) {
        if (err) return reject(err);
        if (!map.hasImage(name)) map.addImage(name, image, { pixelRatio: 2 });
        resolve();
      });
    });
  }

  function addLibraryLayers() {
    map.addSource('libraries', {
      type: 'geojson',
      data: toGeoJson(),
      cluster: true,
      // As the app (LibraryMap.tsx): group only markers that would overlap, up to street level.
      clusterRadius: 24,
      clusterMaxZoom: 15,
    });
    map.addLayer({
      id: 'library-clusters',
      type: 'symbol',
      source: 'libraries',
      filter: ['has', 'point_count'],
      layout: {
        'icon-image': dark ? 'cluster-dark' : 'cluster',
        'icon-size': ['step', ['get', 'point_count'], 0.6, 10, 0.65, 50, 0.7, 200, 0.75],
        'icon-allow-overlap': true,
        'icon-ignore-placement': true,
        'text-field': ['get', 'point_count_abbreviated'],
        'text-size': 13,
        'text-font': ['DIN Pro Bold', 'Arial Unicode MS Bold'],
        'text-allow-overlap': true,
        'text-ignore-placement': true,
      },
      paint: { 'text-color': dark ? '#ece8de' : '#1d2721' },
    });
    map.addLayer({
      id: 'library-markers',
      type: 'symbol',
      source: 'libraries',
      filter: ['!', ['has', 'point_count']],
      layout: {
        'icon-image': 'marker',
        'icon-anchor': 'bottom',
        'icon-allow-overlap': true,
        'icon-ignore-placement': true,
        'icon-size': ['interpolate', ['linear'], ['zoom'], 12, 0.7, 16, 1],
      },
    });

    map.on('click', 'library-clusters', function (e) {
      var feature = e.features[0];
      map.getSource('libraries').getClusterExpansionZoom(feature.properties.cluster_id, function (err, zoom) {
        if (err || zoom == null) return;
        map.easeTo({ center: feature.geometry.coordinates, zoom: zoom, duration: ms(500) });
      });
    });
    map.on('click', 'library-markers', function (e) {
      var lib = libraries[e.features[0].properties.index];
      if (lib) {
        openPopup(lib);
        stat('web_library_opened', { from: 'map' });
      }
    });
    ['library-clusters', 'library-markers'].forEach(function (layer) {
      map.on('mouseenter', layer, function () { map.getCanvas().style.cursor = 'pointer'; });
      map.on('mouseleave', layer, function () { map.getCanvas().style.cursor = ''; });
    });
  }

  function startMap() {
    mapboxgl.accessToken = token;
    map = new mapboxgl.Map({
      container: 'map',
      style: 'mapbox://styles/mapbox/standard',
      // Mapbox Standard set to stay out of the way of the markers, as in the app.
      config: {
        basemap: {
          theme: 'faded',
          lightPreset: dark ? 'night' : 'day',
          showPointOfInterestLabels: false,
          showTransitLabels: false,
          show3dObjects: false,
        },
      },
      bounds: AUSTRALIA,
      hash: 'view', // the view is kept in the address, so a link opens the same place
      maxPitch: 0,
      dragRotate: false,
      touchPitch: false,
      performanceMetricsCollection: false,
      // The panel covers the bottom-left corner on wide screens; the logo must stay visible.
      logoPosition: 'bottom-right',
      customAttribution: 'Libraries: <a href="https://streetlibrary.org.au/">Street Library Australia</a>',
    });
    map.touchZoomRotate.disableRotation();
    map.addControl(new mapboxgl.NavigationControl({ showCompass: false }), 'top-right');

    geolocate = new mapboxgl.GeolocateControl({
      positionOptions: { enableHighAccuracy: true },
      trackUserLocation: true,
      showUserHeading: true,
      fitBoundsOptions: { maxZoom: LOCATED_ZOOM },
    });
    map.addControl(geolocate, 'top-right');
    geolocate.on('geolocate', function (pos) {
      var last = userPosition;
      userPosition = { lat: pos.coords.latitude, lng: pos.coords.longitude };
      locateRow.hidden = true;
      if (!last) {
        stat('web_locate', { result: 'granted' });
        if (window.nrStats) window.nrStats.setLocation('granted');
      }
      // While following, refresh the list only after a real move, not every GPS jitter.
      if (!last || distanceMeters(last.lat, last.lng, userPosition.lat, userPosition.lng) > 50) renderNearest();
    });
    geolocate.on('error', function (err) {
      locateRow.hidden = false;
      var denied = err && err.code === 1;
      stat('web_locate', { result: denied ? 'denied' : 'error' });
      if (denied && window.nrStats) window.nrStats.setLocation('denied');
      setStatus(err && err.code === 1
        ? "Your browser didn't share your location. You can still search the map, or allow location for this site and try again."
        : "Couldn't find your location just now. Try again, or move the map to your area.");
    });

    var mapReady = new Promise(function (resolve) { map.on('load', resolve); });
    var dataReady = loadLibraries();

    mapReady
      .then(function () {
        return Promise.all([
          loadImage('marker', 'images/map/marker.png'),
          loadImage('cluster', 'images/map/cluster.png'),
          loadImage('cluster-dark', 'images/map/cluster-dark.png'),
        ]);
      })
      .then(function () { return dataReady; })
      .then(function () {
        addLibraryLayers();
        stat('web_map_ready');
        locateRow.hidden = !!userPosition || !('geolocation' in navigator);
        renderNearest();
        map.on('moveend', function () { if (!userPosition) renderNearest(); });
      })
      .catch(function (err) {
        console.error(err);
        setStatus("Couldn't load the libraries. Check your connection and reload the page.");
      });
  }

  $('locate').addEventListener('click', function () {
    if (geolocate) geolocate.trigger();
  });

  if (!window.mapboxgl || !token) {
    setStatus("The map can't be shown right now. Please try again later.");
    return;
  }
  if (!mapboxgl.supported || (typeof mapboxgl.supported === 'function' && !mapboxgl.supported())) {
    setStatus("This browser can't show the map (it needs WebGL).");
    return;
  }
  startMap();
})();
