const TRACKER_TYPES = [
  { id: 'day', label: 'Día' },
  { id: 'week', label: 'Semana' },
  { id: 'month', label: 'Mes' },
  { id: 'trimester', label: 'Trimestre' },
  { id: 'semester', label: 'Semestre' },
  { id: 'year', label: 'Año' }
];

const DEFAULT_TRACKERS = [
  { id: 'month', active: true, displayMode: 'completed', precision: 7 },
  { id: 'year', active: true, displayMode: 'completed', precision: 7 },
  { id: 'day', active: false, displayMode: 'completed', precision: 7 },
  { id: 'week', active: false, displayMode: 'completed', precision: 7 },
  { id: 'trimester', active: false, displayMode: 'completed', precision: 7 },
  { id: 'semester', active: false, displayMode: 'completed', precision: 7 }
];

let trackers = [];
let showSettings = false;
let updateIntervalId = null;

// ── Card order persistence ──
const ORDER_KEY = 'timeProgressCardOrder';

function loadCardOrder() {
  try {
    const saved = localStorage.getItem(ORDER_KEY);
    if (saved) return JSON.parse(saved);
  } catch (e) { /* ignore */ }
  return null;
}

function saveCardOrder(orderArray) {
  localStorage.setItem(ORDER_KEY, JSON.stringify(orderArray));
}

function applyCardOrder() {
  const order = loadCardOrder();
  if (!order || !Array.isArray(order)) return;
  trackers.sort((a, b) => {
    const ia = order.indexOf(a.id);
    const ib = order.indexOf(b.id);
    if (ia === -1 && ib === -1) return 0;
    if (ia === -1) return 1;
    if (ib === -1) return -1;
    return ia - ib;
  });
}

// ── Theme management ──
const THEME_KEY = 'timeProgressTheme';
const DEFAULT_THEME = 'dark';

function getStoredTheme() {
  return localStorage.getItem(THEME_KEY) || DEFAULT_THEME;
}

function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  localStorage.setItem(THEME_KEY, theme);
}

function toggleTheme() {
  const current = document.documentElement.getAttribute('data-theme') || DEFAULT_THEME;
  applyTheme(current === 'dark' ? 'light' : 'dark');
}

function initTheme() {
  applyTheme(getStoredTheme());
  const btn = document.getElementById('btn-theme-toggle');
  if (btn) {
    btn.addEventListener('click', toggleTheme);
  }
}

// getProgress function (identical to the original logic)
function getProgress(type, nowTime) {
  const now = new Date(nowTime);
  let start, end;
  
  const year = now.getFullYear();
  const month = now.getMonth();
  const date = now.getDate();

  switch (type) {
    case 'day':
      start = new Date(year, month, date);
      end = new Date(year, month, date + 1);
      break;
    case 'week':
      const dayOfWeek = now.getDay();
      const diffToMonday = now.getDate() - dayOfWeek + (dayOfWeek === 0 ? -6 : 1);
      start = new Date(year, month, diffToMonday);
      end = new Date(start.getTime() + 7 * 24 * 60 * 60 * 1000);
      break;
    case 'month':
      start = new Date(year, month, 1);
      end = new Date(year, month + 1, 1);
      break;
    case 'trimester':
      const startTrimesterMonth = Math.floor(month / 3) * 3;
      start = new Date(year, startTrimesterMonth, 1);
      end = new Date(year, startTrimesterMonth + 3, 1);
      break;
    case 'semester':
      const startSemesterMonth = Math.floor(month / 6) * 6;
      start = new Date(year, startSemesterMonth, 1);
      end = new Date(year, startSemesterMonth + 6, 1);
      break;
    case 'year':
      start = new Date(year, 0, 1);
      end = new Date(year + 1, 0, 1);
      break;
    default:
      return 0;
  }

  const total = end.getTime() - start.getTime();
  const elapsed = nowTime - start.getTime();
  return Math.min(Math.max(elapsed / total, 0), 1);
}

function loadTrackers() {
  try {
    const saved = localStorage.getItem('timeProgressTrackers');
    if (saved) {
      const parsed = JSON.parse(saved);
      trackers = DEFAULT_TRACKERS.map(defaultTracker => {
        const found = parsed.find(p => p.id === defaultTracker.id);
        return found ? { ...defaultTracker, ...found } : defaultTracker;
      });
      applyCardOrder();
      return;
    }
  } catch (e) {
    console.error('Error loading config', e);
  }
  trackers = JSON.parse(JSON.stringify(DEFAULT_TRACKERS));
  applyCardOrder();
}

function saveTrackers() {
  localStorage.setItem('timeProgressTrackers', JSON.stringify(trackers));
}

// Dictionary to store references to DOM elements that need to be updated during tick
const activeDOMElements = {};

function initTrackersView() {
  const contentArea = document.getElementById('content-area');
  contentArea.innerHTML = '';
  
  const activeTrackers = trackers.filter(t => t.active);
  
  if (activeTrackers.length === 0) {
    const emptyDiv = document.createElement('div');
    emptyDiv.className = 'empty-state animate-fade-in';
    emptyDiv.innerHTML = `
      <p class="empty-text">No hay periodos de tiempo activos.</p>
      <button class="btn-primary" id="btn-go-to-settings">Ir a Configuración</button>
    `;
    contentArea.appendChild(emptyDiv);
    
    document.getElementById('btn-go-to-settings').addEventListener('click', () => {
      toggleSettings(true);
    });
    
    stopUpdateLoop();
    return;
  }
  
  const listContainer = document.createElement('div');
  listContainer.className = 'trackers-list animate-fade-in';
  listContainer.id = 'trackers-list';

  // Clear tracker references
  for (const key in activeDOMElements) {
    delete activeDOMElements[key];
  }

  // ── Drag & drop state ──
  let dragSrcId = null;   // tracker.id being dragged
  let dropIndicator = null;

  function getDropIndicator() {
    if (!dropIndicator) {
      dropIndicator = document.createElement('div');
      dropIndicator.className = 'drag-drop-indicator';
    }
    return dropIndicator;
  }

  function removeDropIndicator() {
    if (dropIndicator && dropIndicator.parentNode) {
      dropIndicator.parentNode.removeChild(dropIndicator);
    }
  }

  function buildCard(tracker) {
    const typeInfo = TRACKER_TYPES.find(t => t.id === tracker.id);

    const card = document.createElement('div');
    card.className = 'tracker-card';
    card.dataset.id = tracker.id;
    card.draggable = true;

    // Drag handle
    const handle = document.createElement('div');
    handle.className = 'drag-handle';
    handle.innerHTML = '<span></span><span></span><span></span><span></span><span></span><span></span>';
    handle.setAttribute('aria-hidden', 'true');
    card.appendChild(handle);

    const title = document.createElement('h3');
    title.className = 'tracker-title';
    title.textContent = typeInfo.label;
    card.appendChild(title);

    const infoContainer = document.createElement('div');
    infoContainer.className = 'tracker-progress-info';

    let completedTextNode = null;
    let remainingTextNode = null;

    if (tracker.displayMode === 'completed' || tracker.displayMode === 'both') {
      const section = document.createElement('div');
      section.className = 'progress-section';

      const label = document.createElement('span');
      label.className = 'progress-label';
      label.textContent = 'Completado';

      const value = document.createElement('span');
      value.className = 'progress-value';

      const textNode = document.createTextNode('');
      value.appendChild(textNode);

      const symbol = document.createElement('span');
      symbol.className = 'progress-percent-symbol';
      symbol.textContent = '%';
      value.appendChild(symbol);

      section.appendChild(label);
      section.appendChild(value);
      infoContainer.appendChild(section);

      completedTextNode = textNode;
    }

    if (tracker.displayMode === 'remaining' || tracker.displayMode === 'both') {
      const section = document.createElement('div');
      section.className = 'progress-section';

      const label = document.createElement('span');
      label.className = 'progress-label';
      label.textContent = 'Restante';

      const value = document.createElement('span');
      value.className = 'progress-value';

      const textNode = document.createTextNode('');
      value.appendChild(textNode);

      const symbol = document.createElement('span');
      symbol.className = 'progress-percent-symbol';
      symbol.textContent = '%';
      value.appendChild(symbol);

      section.appendChild(label);
      section.appendChild(value);
      infoContainer.appendChild(section);

      remainingTextNode = textNode;
    }

    card.appendChild(infoContainer);

    // --- Progress bars ---
    let barFillCompleted = null;
    let barFillRemaining = null;

    if (tracker.displayMode === 'completed' || tracker.displayMode === 'both') {
      const barContainer = document.createElement('div');
      barContainer.className = 'progress-bar-container';

      const barFill = document.createElement('div');
      barFill.className = 'progress-bar-fill';
      barContainer.appendChild(barFill);
      card.appendChild(barContainer);
      barFillCompleted = barFill;
    }

    if (tracker.displayMode === 'remaining' || tracker.displayMode === 'both') {
      const barContainer = document.createElement('div');
      barContainer.className = 'progress-bar-container remaining-mode';

      const barFill = document.createElement('div');
      barFill.className = 'progress-bar-fill remaining-mode';
      barContainer.appendChild(barFill);
      card.appendChild(barContainer);
      barFillRemaining = barFill;
    }

    // ── Drag events ──
    card.addEventListener('dragstart', (e) => {
      dragSrcId = tracker.id;
      card.classList.add('is-dragging');
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', tracker.id);
    });

    card.addEventListener('dragend', () => {
      dragSrcId = null;
      card.classList.remove('is-dragging');
      removeDropIndicator();
      // Remove 'drag-over' from all cards
      listContainer.querySelectorAll('.tracker-card').forEach(c => c.classList.remove('drag-over'));
    });

    card.addEventListener('dragover', (e) => {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      if (tracker.id === dragSrcId) return;

      const rect = card.getBoundingClientRect();
      const midY = rect.top + rect.height / 2;
      const indicator = getDropIndicator();

      if (e.clientY < midY) {
        listContainer.insertBefore(indicator, card);
      } else {
        listContainer.insertBefore(indicator, card.nextSibling);
      }
    });

    card.addEventListener('dragleave', (e) => {
      // Only remove indicator if leaving to outside the list
      if (!listContainer.contains(e.relatedTarget)) {
        removeDropIndicator();
      }
    });

    card.addEventListener('drop', (e) => {
      e.preventDefault();
      if (!dragSrcId || dragSrcId === tracker.id) return;

      const rect = card.getBoundingClientRect();
      const midY = rect.top + rect.height / 2;
      const insertBefore = e.clientY < midY;

      // Reorder trackers array
      const srcIdx = trackers.findIndex(t => t.id === dragSrcId);
      const tgtIdx = trackers.findIndex(t => t.id === tracker.id);
      if (srcIdx === -1 || tgtIdx === -1) return;

      const [moved] = trackers.splice(srcIdx, 1);
      const newTgtIdx = trackers.findIndex(t => t.id === tracker.id);
      const insertIdx = insertBefore ? newTgtIdx : newTgtIdx + 1;
      trackers.splice(insertIdx, 0, moved);

      // Persist order
      saveCardOrder(trackers.map(t => t.id));

      // Re-render cards in new order (only active ones)
      removeDropIndicator();
      const newActive = trackers.filter(t => t.active);
      // Clear DOM cards
      listContainer.querySelectorAll('.tracker-card').forEach(c => c.remove());
      // Clear old DOM refs
      for (const key in activeDOMElements) delete activeDOMElements[key];

      newActive.forEach(t => {
        const { card: newCard, refs } = buildCard(t);
        listContainer.appendChild(newCard);
        activeDOMElements[t.id] = refs;
      });
    });

    return {
      card,
      refs: {
        precision: tracker.precision,
        displayMode: tracker.displayMode,
        completedTextNode,
        remainingTextNode,
        barFillCompleted,
        barFillRemaining
      }
    };
  }

  activeTrackers.forEach(tracker => {
    const { card, refs } = buildCard(tracker);
    listContainer.appendChild(card);
    activeDOMElements[tracker.id] = refs;
  });

  contentArea.appendChild(listContainer);

  // Start the tick update loop
  startUpdateLoop();
}

function updateTick() {
  const nowTime = Date.now();
  Object.keys(activeDOMElements).forEach(id => {
    const elRefs = activeDOMElements[id];
    const progressFraction = getProgress(id, nowTime);
    
    const completedPercent = (progressFraction * 100).toFixed(elRefs.precision);
    const remainingPercent = ((1 - progressFraction) * 100).toFixed(elRefs.precision);
    
    if (elRefs.completedTextNode) {
      elRefs.completedTextNode.nodeValue = completedPercent;
    }
    if (elRefs.remainingTextNode) {
      elRefs.remainingTextNode.nodeValue = remainingPercent;
    }
    // Blue bar: grows with completed fraction
    if (elRefs.barFillCompleted) {
      elRefs.barFillCompleted.style.width = `${progressFraction * 100}%`;
    }
    // Amber bar: shrinks with remaining fraction
    if (elRefs.barFillRemaining) {
      elRefs.barFillRemaining.style.width = `${(1 - progressFraction) * 100}%`;
    }
  });
}

function startUpdateLoop() {
  stopUpdateLoop();
  updateTick(); // immediate update
  updateIntervalId = setInterval(updateTick, 50);
}

function stopUpdateLoop() {
  if (updateIntervalId) {
    clearInterval(updateIntervalId);
    updateIntervalId = null;
  }
}

function initSettingsView() {
  stopUpdateLoop();
  
  const contentArea = document.getElementById('content-area');
  contentArea.innerHTML = '';
  
  const settingsDiv = document.createElement('div');
  settingsDiv.className = 'settings-container animate-slide-in';
  
  const headerDiv = document.createElement('div');
  headerDiv.className = 'settings-header';
  
  const title = document.createElement('h2');
  title.className = 'settings-title';
  title.textContent = 'Configuración de visualización';
  
  const subtitle = document.createElement('p');
  subtitle.className = 'settings-subtitle';
  subtitle.textContent = 'Selecciona qué periodos deseas rastrear y cómo visualizar la información.';
  
  headerDiv.appendChild(title);
  headerDiv.appendChild(subtitle);
  settingsDiv.appendChild(headerDiv);
  
  const listContainer = document.createElement('div');
  listContainer.className = 'settings-list';
  
  trackers.forEach(tracker => {
    const typeInfo = TRACKER_TYPES.find(t => t.id === tracker.id);
    
    const card = document.createElement('div');
    card.className = 'setting-card';
    card.dataset.id = tracker.id;
    
    const cardHeader = document.createElement('div');
    cardHeader.className = 'setting-card-header';
    
    const label = document.createElement('label');
    label.className = 'setting-label';
    
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.className = 'checkbox-input';
    checkbox.checked = tracker.active;
    
    const spanText = document.createElement('span');
    spanText.textContent = typeInfo.label;
    
    label.appendChild(checkbox);
    label.appendChild(spanText);
    cardHeader.appendChild(label);
    card.appendChild(cardHeader);
    
    // Body (for input configurations when checked)
    const cardBody = document.createElement('div');
    cardBody.className = 'setting-card-body';
    if (!tracker.active) {
      cardBody.style.display = 'none';
    }
    
    // Display Mode selector
    const displayModeGroup = document.createElement('div');
    displayModeGroup.className = 'input-group';
    
    const displayModeLabel = document.createElement('label');
    displayModeLabel.className = 'input-label';
    displayModeLabel.textContent = 'Modo de visualización';
    
    const select = document.createElement('select');
    select.className = 'form-input';
    
    const optCompleted = document.createElement('option');
    optCompleted.value = 'completed';
    optCompleted.textContent = 'Completado';
    if (tracker.displayMode === 'completed') optCompleted.selected = true;
    
    const optRemaining = document.createElement('option');
    optRemaining.value = 'remaining';
    optRemaining.textContent = 'Restante';
    if (tracker.displayMode === 'remaining') optRemaining.selected = true;
    
    const optBoth = document.createElement('option');
    optBoth.value = 'both';
    optBoth.textContent = 'Ambos';
    if (tracker.displayMode === 'both') optBoth.selected = true;
    
    select.appendChild(optCompleted);
    select.appendChild(optRemaining);
    select.appendChild(optBoth);
    
    displayModeGroup.appendChild(displayModeLabel);
    displayModeGroup.appendChild(select);
    cardBody.appendChild(displayModeGroup);
    
    // Precision input
    const precisionGroup = document.createElement('div');
    precisionGroup.className = 'input-group';
    
    const precisionLabel = document.createElement('label');
    precisionLabel.className = 'input-label';
    precisionLabel.textContent = 'Precisión (Decimales)';
    
    const precisionInput = document.createElement('input');
    precisionInput.type = 'number';
    precisionInput.className = 'form-input';
    precisionInput.min = '0';
    precisionInput.max = '12';
    precisionInput.value = tracker.precision;
    
    precisionGroup.appendChild(precisionLabel);
    precisionGroup.appendChild(precisionInput);
    cardBody.appendChild(precisionGroup);
    
    card.appendChild(cardBody);
    listContainer.appendChild(card);
    
    // Event listeners for configuration updates
    checkbox.addEventListener('change', (e) => {
      const active = e.target.checked;
      tracker.active = active;
      cardBody.style.display = active ? 'flex' : 'none';
      saveTrackers();
    });
    
    select.addEventListener('change', (e) => {
      tracker.displayMode = e.target.value;
      saveTrackers();
    });
    
    precisionInput.addEventListener('input', (e) => {
      let precision = parseInt(e.target.value, 10);
      if (isNaN(precision)) precision = 0;
      if (precision < 0) precision = 0;
      if (precision > 12) precision = 12;
      tracker.precision = precision;
      saveTrackers();
    });
  });
  
  settingsDiv.appendChild(listContainer);
  contentArea.appendChild(settingsDiv);
}

function toggleSettings(forceState = null) {
  showSettings = (forceState !== null) ? forceState : !showSettings;
  const btnToggle = document.getElementById('btn-toggle-settings');
  
  if (showSettings) {
    btnToggle.textContent = 'Cerrar';
    initSettingsView();
  } else {
    btnToggle.textContent = 'Configurar';
    initTrackersView();
  }
}

// Initial boot
document.addEventListener('DOMContentLoaded', () => {
  initTheme();
  loadTrackers();
  
  const btnToggle = document.getElementById('btn-toggle-settings');
  btnToggle.addEventListener('click', () => {
    toggleSettings();
  });
  
  // Start with trackers view
  initTrackersView();
});
