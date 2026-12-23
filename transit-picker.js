export function wireTransitPicker(configs, choose) {
  const dialog = document.getElementById('station-picker');
  const title = document.getElementById('station-picker-title');
  const label = document.getElementById('station-label');
  const search = document.getElementById('station-search');
  const list = document.getElementById('station-results');
  const count = document.getElementById('station-count');
  let active;

  function render() {
    const terms = search.value.toLowerCase().trim().split(/\s+/);
    const results = active.ordered.filter(([id, stop]) => {
      const text = `${stop.name} ${stop.borough ?? ''} ${active.labels(id)}`.toLowerCase();
      return terms.every(term => text.includes(term));
    });
    count.textContent = results.length > 24
      ? `Showing 24 of ${results.length} ${active.plural}` : `${results.length} ${active.plural}`;
    const rows = [];
    for (const [id, stop] of results.slice(0, 24)) {
      const row = document.createElement('li');
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = stop.name;
      const meta = document.createElement('span');
      meta.textContent = [stop.borough, active.labels(id)].filter(Boolean).join(' · ');
      button.append(meta);
      button.addEventListener('click', () => {
        dialog.close();
        choose(id, active.suffix);
      });
      row.append(button);
      rows.push(row);
    }
    list.replaceChildren(...rows);
  }

  search.addEventListener('input', render);
  for (const config of configs) {
    const ordered = Object.entries(config.stops)
      .filter(([id]) => config.available?.(id) ?? true)
      .sort(([, a], [, b]) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    document.getElementById(config.opener).addEventListener('click', () => {
      active = { ...config, ordered };
      title.textContent = config.title;
      label.textContent = config.label;
      search.placeholder = config.placeholder;
      search.value = '';
      render();
      dialog.showModal();
    });
  }
}
