function mountOriginalTree(document, data, environment) {
const {requestAnimationFrame, ResizeObserver} = environment;

const NODES = data.NODES;
const STATUS = data.STATUS;
const WEEK = data.WEEK;
const BORDER = data.BORDER;
const DUE = data.DUE;
const THEME = data.THEME;
const SVG = 'http://www.w3.org/2000/svg';
const svg = document.getElementById('svg');
const pathNav = document.getElementById('path');
const detail = document.getElementById('detail');
let focus = 0, view = null;

function children(p) { return NODES.map((n, i) => (n.parent === p ? i : -1)).filter(i => i >= 0); }
function ancestors(i) { const out = []; while (i !== null && i !== undefined) { out.unshift(i); i = NODES[i].parent; } return out; }
function inside(i, root) { while (i !== null && i !== undefined) { if (i === root) return true; i = NODES[i].parent; } return false; }

function fill(n) { return !THEME.workflow && n.children && !n.priority ? 'none' : ((!THEME.workflow && n.dueFill) || STATUS[n.status][1]); }
function stroke(n) { return BORDER[n.priority] ? [THEME.workflow ? THEME.branch : WEEK[n.week][1], BORDER[n.priority]] : [THEME.branch, 0.9]; }

const circles = NODES.map((n, i) => {
  if (i === 0) return null;
  const c = document.createElementNS(SVG, 'circle');
  const [colour, width] = stroke(n);
  c.setAttribute('cx', n.x); c.setAttribute('cy', n.y); c.setAttribute('r', n.r-width/2);
  c.setAttribute('fill', fill(n));
  // A transparent branch still takes the click on its whole area, not only on its border.
  c.setAttribute('pointer-events', 'all');
  c.setAttribute('stroke', n.week === 'both' && n.priority ? THEME.orange : colour); c.setAttribute('stroke-width', width);
  c.setAttribute('aria-label', 'Bubble ' + n.title);
  c.setAttribute('aria-description', n.hover);
  c.addEventListener('click', e => { e.stopPropagation(); open(i); });
  svg.appendChild(c);
  if (n.week === 'both' && n.priority) {
    // Worked on this week and planned for next week: an orange ring around the blue border.
    const ring = document.createElementNS(SVG, 'circle');
    const w = BORDER[n.priority];
    ring.setAttribute('cx', n.x); ring.setAttribute('cy', n.y); ring.setAttribute('r', n.r-w*1.5);
    ring.setAttribute('fill', 'none'); ring.setAttribute('stroke', colour);
    ring.setAttribute('stroke-width', w);
    ring.style.pointerEvents = 'none';
    ring.dataset.ring = i;
    svg.appendChild(ring);
  }
  c.addEventListener('mouseenter', event => show(i, event));
  c.addEventListener('mousemove', event => show(i, event));
  c.addEventListener('mouseleave', () => { detail.hidden = true; });
  return c;
});
const labelLayer = document.createElementNS(SVG, 'g');
svg.appendChild(labelLayer);

function show(i, point) {
  const n = NODES[i];
  detail.dataset.reference = n.id;
  if (point) { detail.dataset.pointerX = point.clientX; detail.dataset.pointerY = point.clientY; }
  const signature = JSON.stringify([n.title, n.description, n.status, n.priority, n.complexity, n.due, n.week]);
  if (detail.dataset.task !== signature) {
    detail.dataset.task = signature;
    const title = document.createElement('strong'); title.textContent = n.title;
    const text = document.createElement('p'); text.textContent = n.description;
    const fields = document.createElement('dl');
    const values = [['Status', STATUS[n.status][0]], ['Priority', n.priority || 'None'], ['Complexity', String(n.complexity)]];
    if (n.due) values.push(['Due date', n.due]);
    if (!THEME.workflow && WEEK[n.week][0] !== 'neither') values.push(['Planning', WEEK[n.week][0]]);
    for (const [name, value] of values) {
      const label = document.createElement('dt'); label.textContent = name;
      const content = document.createElement('dd'); content.textContent = value;
      fields.append(label, content);
    }
    detail.replaceChildren(title, text, fields);
  }
  detail.hidden = false;
  const chart = document.getElementById('chart').getBoundingClientRect();
  const gap = parseFloat(getComputedStyle(detail).fontSize) / 2;
  const left = Math.max(gap, chart.left + gap), top = Math.max(gap, chart.top + gap);
  const right = Math.min(innerWidth - gap, chart.right - gap), bottom = Math.min(innerHeight - gap, chart.bottom - gap);
  detail.style.setProperty('--tip-width', Math.max(0, right - left) + 'px');
  detail.style.maxHeight = Math.max(0, bottom - top) + 'px';
  const bounds = detail.getBoundingClientRect();
  const x = point?.clientX ?? circles[i].getBoundingClientRect().right;
  const y = point?.clientY ?? circles[i].getBoundingClientRect().top;
  detail.style.setProperty('--tip-x', Math.max(left, Math.min(x + gap, right - bounds.width)) + 'px');
  detail.style.setProperty('--tip-y', Math.max(top, Math.min(y + gap, bottom - bounds.height)) + 'px');
}

function open(i) {
  detail.hidden = true;
  const n = NODES[i];
  const target = n.children ? i : (n.parent === null ? 0 : n.parent);
  focus = target;
  render(true);
}
function up() { detail.hidden = true; if (focus !== 0) { focus = NODES[focus].parent; render(true); } }
svg.addEventListener('click', up);
document.addEventListener('keydown', e => { if (e.key === 'Escape') up(); });

function labels() {
  if (!view) return;
  const previous = new Map([...labelLayer.children].map(element => [element.dataset.labelKey, element]));
  const retained = new Set();
  const retain = (element, key) => {
    element.dataset.labelKey = key;
    retained.add(element);
    if (!element.isConnected) labelLayer.appendChild(element);
  };
  const bounds = svg.getBoundingClientRect();
  if (!bounds.width || !bounds.height) return;
  NODES.forEach((n, i) => {
    const cfg = n.label;
    if (i === focus || !cfg || !inside(i, focus)) return;
    const size = cfg.size;
    const key = String(n.id || i);
    const signature = JSON.stringify([i, n.x, n.y, cfg, n.priority, n.dueInk, n.status, fill(n)]);
    const t = previous.get('text:' + key) || document.createElementNS(SVG, 'text');
    if (t.dataset.signature === signature) {
      retain(t, 'text:' + key);
      const path = previous.get('path:' + key);
      if (path) retain(path, 'path:' + key);
      return;
    }
    t.replaceChildren();
    t.removeAttribute('dominant-baseline');
    t.dataset.signature = signature;
    t.dataset.labelFor = i;
    t.setAttribute('font-size', size);
    t.setAttribute('font-weight', cfg.weight);
    t.setAttribute('fill', THEME.workflow ? STATUS[n.status][2] : (n.priority ? (n.dueInk || STATUS[n.status][2]) : THEME.ink));
    t.setAttribute('stroke', fill(n) === 'none' ? THEME.surface : fill(n));
    t.setAttribute('stroke-width', size * 0.08);
    if (cfg.kind === 'lines') {
      cfg.lines.forEach((line, j) => {
        const span = document.createElementNS(SVG, 'tspan');
        span.setAttribute('x', n.x + (cfg.dx || 0));
        span.setAttribute('y', n.y + (cfg.dy || 0) + ((j - (cfg.lines.length - 1) / 2) * THEME.lineHeight - line.middle) * size);
        span.textContent = line.text;
        t.appendChild(span);
      });
    } else {
      let start = cfg.start, end = cfg.end;
      const sweep = Math.sin((start + end) / 2) < 0 ? 1 : 0;
      if (!sweep) [start, end] = [end, start];
      const path = previous.get('path:' + key) || document.createElementNS(SVG, 'path');
      const id = 'arc' + i;
      path.setAttribute('id', id);
      path.setAttribute('fill', 'none');
      path.setAttribute('d', 'M ' + (n.x + cfg.radius * Math.cos(start)) + ' ' + (n.y + cfg.radius * Math.sin(start))
        + ' A ' + cfg.radius + ' ' + cfg.radius + ' 0 ' + (Math.abs(end - start) > Math.PI ? 1 : 0) + ' ' + sweep
        + ' ' + (n.x + cfg.radius * Math.cos(end)) + ' ' + (n.y + cfg.radius * Math.sin(end)));
      retain(path, 'path:' + key);
      t.setAttribute('dominant-baseline', 'middle');
      const text = document.createElementNS(SVG, 'textPath');
      text.setAttribute('href', '#' + id);
      text.setAttribute('startOffset', '50%');
      text.textContent = cfg.text;
      t.appendChild(text);
    }
    retain(t, 'text:' + key);
  });
  for (const element of previous.values()) if (!retained.has(element)) element.remove();
}

function render(animate) {
  const n = NODES[focus];
  let goal = { x: n.x, y: n.y, w: n.r * 2.08, h: n.r * 2.08 };
  if (focus === 0) {
    const roots = children(0).map(i => NODES[i]);
    const left = Math.min(...roots.map(c => c.x - c.r)), right = Math.max(...roots.map(c => c.x + c.r));
    const top = Math.min(...roots.map(c => c.y - c.r)), bottom = Math.max(...roots.map(c => c.y + c.r));
    goal = { x: (left + right) / 2, y: (top + bottom) / 2, w: (right - left) * 1.04, h: (bottom - top) * 1.04 };
  }
  pathNav.textContent = '';
  for (const i of ancestors(focus)) {
    const b = document.createElement('button'); b.type = 'button';
    b.textContent = i === 0 ? 'All' : NODES[i].title;
    b.setAttribute('aria-label', b.textContent);
    b.addEventListener('click', () => { focus = i; render(true); });
    pathNav.appendChild(b);
  }
  circles.forEach((c, i) => {
    if (!c) return;
    c.style.display = inside(i, focus) ? '' : 'none';
    c.setAttribute('pointer-events', i === focus ? 'none' : 'all');
  });
  svg.querySelectorAll('circle[data-ring]').forEach(r => {
    const i = Number(r.dataset.ring);
    r.style.display = inside(i, focus) ? '' : 'none';
  });
  const start = view || goal, t0 = performance.now(), time = animate && view ? 550 : 0;
  function step(now) {
    const k = time ? Math.min(1, (now - t0) / time) : 1;
    const e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
    view = { x: start.x + (goal.x - start.x) * e, y: start.y + (goal.y - start.y) * e, w: start.w + (goal.w - start.w) * e, h: start.h + (goal.h - start.h) * e };
    svg.setAttribute('viewBox', (view.x - view.w / 2) + ' ' + (view.y - view.h / 2) + ' ' + view.w + ' ' + view.h);
    labels();
    if (k < 1) requestAnimationFrame(step);
  }
  requestAnimationFrame(step);
}

function legend(id, entries) {
  const ul = document.getElementById(id);
  ul.parentElement.hidden = !entries.length;
  ul.replaceChildren();
  for (const [name, fill, colour, width, ring] of entries) {
    const li = document.createElement('li');
    const s = document.createElement('span'); s.className = 'swatch';
    s.style.background = fill; s.style.border = width + 'px solid ' + colour;
    if (ring) s.style.boxShadow = '0 0 0 3px ' + ring;
    li.append(s, document.createTextNode(name)); ul.appendChild(li);
  }
}
function refreshLegend() {
legend('status', Object.values(STATUS).map(s => [s[0], s[1], THEME.grey, 1]).concat([['branch of the structure', 'transparent', THEME.branch, 1]]));
legend('priority', THEME.priorities ? THEME.priorities.map(p => [[p.code,p.label].filter(Boolean).join(' '), '#fff', THEME.branch, p.border_width]) : [['H high', '#fff', THEME.quiet, BORDER.H], ['M medium', '#fff', THEME.quiet, BORDER.M], ['L low', '#fff', THEME.quiet, BORDER.L]]);
legend('week', THEME.workflow ? [] : Object.entries(WEEK).map(([k, w]) => [w[0], '#fff', w[1], 3, k === 'both' ? THEME.orange : '']));
legend('due', DUE.map(([name, colour]) => [name, colour, THEME.grey, 1]));
}
refreshLegend();
render(false);
new ResizeObserver(labels).observe(svg);
document.fonts.ready.then(labels);

return {document, NODES, STATUS, WEEK, BORDER, DUE, THEME, SVG, svg, circles, labelLayer, refreshLegend, children, ancestors, inside, fill, stroke, show, open, labels, get focus() { return focus; }, set focus(value) { focus = value; }};
}

export class TaskTreeElement extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({mode: 'open'});
    this.resources = [];
  }
  disconnectedCallback() { this.dispose(); }
  dispose() {
    for (const release of this.resources.splice(0)) release();
  }
  setDocument(data) {
    this.dispose();
    const globalDocument = this.ownerDocument;
    const root = this.shadowRoot;
    const abort = new AbortController();
    this.resources.push(() => abort.abort());
    root.replaceChildren();
    const style = globalDocument.createElement('style');
    style.textContent = data.styles.replace(':root {', ':host {').replace('body {', '.tree-document {');
    const body = globalDocument.createElement('div');
    body.className = 'tree-document';
    const template = globalDocument.createElement('template');
    template.innerHTML = data.body;
    body.append(template.content.cloneNode(true));
    root.append(style, body);
    if (!globalDocument.querySelector('style[data-task-tree-fonts]')) {
      const fonts = globalDocument.createElement('style');
      fonts.dataset.taskTreeFonts = '';
      fonts.textContent = data.fonts;
      globalDocument.head.append(fonts);
    }
    const document = {
      body, documentElement: this, fonts: globalDocument.fonts,
      getElementById: id => root.getElementById(id),
      querySelector: selector => root.querySelector(selector.replaceAll('body>', '.tree-document>')),
      querySelectorAll: selector => root.querySelectorAll(selector.replaceAll('body>', '.tree-document>')),
      createElement: name => globalDocument.createElement(name),
      createElementNS: (ns, name) => globalDocument.createElementNS(ns, name),
      createTextNode: text => globalDocument.createTextNode(text),
      addEventListener: (name, callback, options) => root.addEventListener(name, callback, {
        ...(typeof options === 'boolean' ? {capture: options} : options), signal: abort.signal
      })
    };
    const frames = new Set();
    const resources = this.resources;
    const environment = {
      requestAnimationFrame: callback => {
        const id = requestAnimationFrame(time => { frames.delete(id); if (!abort.signal.aborted) callback(time); });
        frames.add(id); return id;
      },
      ResizeObserver: class extends ResizeObserver {
        constructor(callback) { super(callback); resources.push(() => this.disconnect()); }
      }
    };
    resources.push(() => { for (const id of frames) cancelAnimationFrame(id); });
    this.renderer = mountOriginalTree(document, data, environment);
    this.dataset.lifecycle = String((Number(this.dataset.lifecycle) || 0) + 1);
    return this.renderer;
  }
}
if (!customElements.get('task-tree-view')) customElements.define('task-tree-view', TaskTreeElement);
