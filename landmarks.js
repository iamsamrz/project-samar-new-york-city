import { photographedLandmark } from './facade-photos.js';

export function wireLandmarks(catalog, select, navigate, onOpen) {
  const dialog = document.getElementById('landmarks');
  const toggle = document.getElementById('landmarks-open');
  const search = document.getElementById('landmark-search');
  const borough = document.getElementById('landmark-borough');
  const list = document.getElementById('landmark-list');
  const count = document.getElementById('landmark-results');
  const featuredFirst = [...catalog].sort((a, b) => Number(Boolean(b.skyline)) - Number(Boolean(a.skyline))
    || Number(b.featured) - Number(a.featured) || a.name.localeCompare(b.name));

  function render() {
    const query = search.value.trim().toLocaleLowerCase();
    const filters = borough.value;
    const items = featuredFirst.filter(item => (!filters || item.borough === filters)
      && (!query || [item.name, ...(item.aliases ?? [])].some(name => name.toLocaleLowerCase().includes(query))));
    count.textContent = items.length > 60
      ? `Showing 60 of ${items.length.toLocaleString()} landmarks. Narrow your search to see more.`
      : `${items.length.toLocaleString()} ${items.length === 1 ? 'landmark' : 'landmarks'}`;
    list.replaceChildren();
    const elements = document.createDocumentFragment();
    for (const item of items.slice(0, 60)) {
      const row = document.createElement('li');
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = item.name;
      const meta = document.createElement('span');
      const detail = photographedLandmark(item.id) ? ' · Photo façade' : item.model ? ' · 3D model' : '';
      meta.textContent = item.borough + detail;
      button.append(meta);
      button.addEventListener('click', () => {
        dialog.close();
        select(item);
      });
      const route = document.createElement('button');
      route.type = 'button';
      route.className = 'landmark-route';
      route.textContent = 'Ride to ↗';
      route.setAttribute('aria-label', `Ride to ${item.name}`);
      route.addEventListener('click', () => {
        dialog.close();
        navigate(item);
      });
      row.append(button, route);
      elements.append(row);
    }
    list.append(elements);
    list.scrollTop = 0;
  }
  search.addEventListener('input', render);
  borough.addEventListener('change', render);
  toggle.addEventListener('click', () => {
    onOpen();
    render();
    dialog.showModal();
  });
  toggle.disabled = false;
}
