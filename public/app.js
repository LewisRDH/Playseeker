const statusEl = document.getElementById('status');
const listEl = document.getElementById('playgroundList');
const locateBtn = document.getElementById('locateBtn');
const dialog = document.getElementById('detailsDialog');
const detailsForm = document.getElementById('detailsForm');
const cancelBtn = document.getElementById('cancelBtn');
const selectedName = document.getElementById('selectedName');

const map = L.map('map').setView([40.7128, -74.006], 13);
L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
  maxZoom: 19,
  attribution: '&copy; OpenStreetMap contributors'
}).addTo(map);

const markersLayer = L.layerGroup().addTo(map);
let selectedPlayground = null;
let mergedPlaygrounds = [];

const overpassQuery = (lat, lon, radiusMeters = 3000) => `
[out:json][timeout:25];
(
  node["leisure"="playground"](around:${radiusMeters},${lat},${lon});
  way["leisure"="playground"](around:${radiusMeters},${lat},${lon});
  relation["leisure"="playground"](around:${radiusMeters},${lat},${lon});
);
out center tags;
`;

function inferAgeRange(amenities = {}) {
  let min = 2;
  let max = 12;

  if (amenities.swings || amenities.sandbox) {
    min = 1;
  }
  if (amenities.slides || amenities.fence) {
    min = Math.min(min, 2);
  }
  if (amenities.skate || amenities.climbing_wall) {
    max = 16;
  }

  return `${min}-${max}`;
}

function boolTag(value) {
  return value === 'yes' || value === 'true' || value === true;
}

function osmAmenityMap(tags = {}) {
  return {
    swings: boolTag(tags.playground_swing) || (tags.playground === 'swing'),
    slides: boolTag(tags.playground_slide) || (tags.playground === 'slide'),
    sandbox: boolTag(tags.playground_sandbox) || (tags.playground === 'sandpit'),
    toilets: boolTag(tags.toilets),
    restrooms: boolTag(tags.toilets),
    drinkingWater: boolTag(tags.drinking_water),
    shade: boolTag(tags.shade),
    fence: boolTag(tags.fenced),
    wheelchair: tags.wheelchair === 'yes',
    picnicTables: boolTag(tags.picnic_table)
  };
}

function amenitiesToList(amenities = {}) {
  return Object.entries(amenities)
    .filter(([, present]) => Boolean(present))
    .map(([key]) => key.replace(/([A-Z])/g, ' $1').replace(/^./, s => s.toUpperCase()));
}

function mergePlaygrounds(osmList, communityList) {
  const bySource = new Map();

  osmList.forEach(item => {
    bySource.set(item.id, item);
  });

  communityList.forEach(sub => {
    if (sub.sourceId && bySource.has(sub.sourceId)) {
      const found = bySource.get(sub.sourceId);
      const mergedAmenities = { ...found.amenities, ...sub.amenities };
      bySource.set(sub.sourceId, {
        ...found,
        name: sub.name || found.name,
        notes: [found.notes, sub.notes].filter(Boolean).join(' | '),
        ageSuggestion: `${sub.minAge}-${sub.maxAge}`,
        amenities: mergedAmenities,
        hasCommunityDetails: true
      });
      return;
    }

    const syntheticId = sub.sourceId || sub.id;
    bySource.set(syntheticId, {
      id: syntheticId,
      lat: sub.lat,
      lon: sub.lon,
      name: sub.name || 'Community Added Playground',
      amenities: sub.amenities || {},
      ageSuggestion: `${sub.minAge}-${sub.maxAge}`,
      notes: sub.notes,
      hasCommunityDetails: true
    });
  });

  return [...bySource.values()];
}

function renderList() {
  listEl.innerHTML = '';

  if (!mergedPlaygrounds.length) {
    listEl.innerHTML = '<li>No playgrounds found in this area yet.</li>';
    return;
  }

  for (const playground of mergedPlaygrounds) {
    const item = document.createElement('li');
    item.className = 'card';

    const amenityBadges = amenitiesToList(playground.amenities)
      .map(name => `<span class="chip">${name}</span>`)
      .join('') || '<span class="chip">No details yet</span>';

    item.innerHTML = `
      <h3>${playground.name}</h3>
      <p><strong>Age suggestion:</strong> ${playground.ageSuggestion || inferAgeRange(playground.amenities)}</p>
      <p>${playground.notes || 'No notes yet.'}</p>
      <div>${amenityBadges}</div>
      <button data-id="${playground.id}" style="margin-top:0.5rem;">${playground.hasCommunityDetails ? 'Add more details' : 'Add details'}</button>
    `;

    item.querySelector('button').addEventListener('click', () => {
      openDetails(playground);
      map.setView([playground.lat, playground.lon], 17);
    });

    listEl.appendChild(item);
  }
}

function renderMarkers() {
  markersLayer.clearLayers();

  mergedPlaygrounds.forEach(playground => {
    const marker = L.marker([playground.lat, playground.lon]).addTo(markersLayer);
    const amenities = amenitiesToList(playground.amenities).join(', ') || 'No details yet';

    marker.bindPopup(`
      <strong>${playground.name}</strong><br/>
      Age: ${playground.ageSuggestion || inferAgeRange(playground.amenities)}<br/>
      Amenities: ${amenities}<br/>
      <em>${playground.notes || ''}</em>
    `);
  });
}

async function fetchCommunitySubmissions() {
  const response = await fetch('/api/submissions');
  if (!response.ok) throw new Error('Could not load community submissions.');
  return response.json();
}

async function fetchPlaygrounds(lat, lon) {
  const query = overpassQuery(lat, lon);
  const response = await fetch('https://overpass-api.de/api/interpreter', {
    method: 'POST',
    body: query
  });

  if (!response.ok) {
    throw new Error('Could not fetch playgrounds from OpenStreetMap.');
  }

  const data = await response.json();
  return (data.elements || []).map(element => {
    const tags = element.tags || {};
    return {
      id: `${element.type}/${element.id}`,
      lat: element.lat ?? element.center?.lat,
      lon: element.lon ?? element.center?.lon,
      name: tags.name || 'Unnamed Playground',
      amenities: osmAmenityMap(tags),
      notes: tags.description || '',
      ageSuggestion: tags.min_age && tags.max_age ? `${tags.min_age}-${tags.max_age}` : inferAgeRange(osmAmenityMap(tags))
    };
  }).filter(item => item.lat && item.lon);
}

function openDetails(playground) {
  selectedPlayground = playground;
  selectedName.textContent = `For: ${playground.name}`;
  document.getElementById('name').value = playground.name || '';
  document.getElementById('notes').value = '';
  document.getElementById('minAge').value = Number((playground.ageSuggestion || '2-12').split('-')[0]);
  document.getElementById('maxAge').value = Number((playground.ageSuggestion || '2-12').split('-')[1]);

  const checks = detailsForm.querySelectorAll('input[name="amenities"]');
  checks.forEach(input => {
    input.checked = Boolean(playground.amenities?.[input.value]);
  });

  dialog.showModal();
}

async function loadArea(lat, lon) {
  statusEl.textContent = 'Loading local playgrounds…';

  try {
    const [osmPlaygrounds, submissions] = await Promise.all([
      fetchPlaygrounds(lat, lon),
      fetchCommunitySubmissions()
    ]);

    mergedPlaygrounds = mergePlaygrounds(osmPlaygrounds, submissions);
    renderMarkers();
    renderList();
    statusEl.textContent = `Showing ${mergedPlaygrounds.length} playground(s).`;
  } catch (error) {
    statusEl.textContent = error.message;
  }
}

locateBtn.addEventListener('click', () => {
  if (!navigator.geolocation) {
    statusEl.textContent = 'Geolocation is not available in this browser.';
    return;
  }

  navigator.geolocation.getCurrentPosition(
    position => {
      const { latitude, longitude } = position.coords;
      map.setView([latitude, longitude], 14);
      loadArea(latitude, longitude);
    },
    () => {
      statusEl.textContent = 'Could not get your location. Showing New York City as default.';
      loadArea(40.7128, -74.006);
    }
  );
});

detailsForm.addEventListener('submit', async event => {
  event.preventDefault();

  if (!selectedPlayground) return;

  const amenities = {};
  detailsForm.querySelectorAll('input[name="amenities"]').forEach(input => {
    amenities[input.value] = input.checked;
  });

  const payload = {
    sourceId: selectedPlayground.id,
    name: document.getElementById('name').value,
    lat: selectedPlayground.lat,
    lon: selectedPlayground.lon,
    minAge: Number(document.getElementById('minAge').value),
    maxAge: Number(document.getElementById('maxAge').value),
    notes: document.getElementById('notes').value,
    amenities
  };

  const response = await fetch('/api/submissions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });

  if (!response.ok) {
    const err = await response.json();
    alert(err.error || 'Could not save details.');
    return;
  }

  dialog.close();
  await loadArea(map.getCenter().lat, map.getCenter().lng);
});

cancelBtn.addEventListener('click', () => dialog.close());

loadArea(40.7128, -74.006);
