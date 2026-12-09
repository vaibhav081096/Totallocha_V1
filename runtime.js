/*
 * Totallocha prototype runtime.
 * Renders the screen templates in /components (plain HTML with {{holes}},
 * <sc-if>, <sc-for>, <dc-import> and Shadcn <x-import> tags) and patches the
 * page in place on every state change, so inputs keep focus while typing.
 * No framework, no build step: open index.html through any static server.
 */
(function () {
  'use strict';

  class DCLogic {
    constructor(props) { this.props = props || {}; this.state = {}; }
    setState(update) {
      const next = typeof update === 'function' ? update(this.state) : update;
      this.state = Object.assign({}, this.state, next);
      schedule();
    }
  }

  const registry = {};      // component name -> { root, Cls, defaults }
  const instances = {};     // instance key -> component instance
  let rootName = null, rootProps = {}, mountEl = null, queued = false, mountedKeys = new Set();

  // Template tags that the HTML parser would move out of tables are rewritten to <template>.
  function prepare(html) {
    return html
      .replace(/<sc-for\b/g, '<template data-sc="for"').replace(/<\/sc-for>/g, '</template>')
      .replace(/<sc-if\b/g, '<template data-sc="if"').replace(/<\/sc-if>/g, '</template>');
  }

  function define(name, source) {
    const doc = new DOMParser().parseFromString(prepare(source), 'text/html');
    const xdc = doc.querySelector('x-dc');
    const helmet = xdc.querySelector('helmet');
    if (helmet) helmet.remove();
    const root = Array.from(xdc.children)[0];
    const script = doc.querySelector('script[data-dc-script]');
    let defaults = {};
    try {
      const meta = JSON.parse(script.getAttribute('data-props') || '{}');
      Object.keys(meta).forEach(k => { if (k[0] !== '$' && meta[k] && 'default' in meta[k]) defaults[k] = meta[k].default; });
    } catch (e) { /* no declared props */ }
    const Cls = new Function('DCLogic', script.textContent + '\nreturn Component;')(DCLogic);
    registry[name] = { root, Cls, defaults };
  }

  // ---------- holes ----------
  const HOLE = /\{\{\s*([^}]+?)\s*\}\}/g;
  function lookup(scope, path) {
    if (path === 'true') return true;
    if (path === 'false') return false;
    let v = scope;
    for (const part of path.split('.')) { if (v == null) return undefined; v = v[part]; }
    return v;
  }
  function evalAttr(raw, scope) {
    const whole = raw.match(/^\{\{\s*([^}]+?)\s*\}\}$/);
    if (whole) return lookup(scope, whole[1]);
    return raw.replace(HOLE, (_, p) => { const v = lookup(scope, p); return v == null ? '' : String(v); });
  }

  // ---------- events ----------
  function dispatcher(ev) { const h = this.__h && this.__h[ev.type]; if (h) h(ev); }
  function listen(el, type) {
    el.__on = el.__on || {};
    if (!el.__on[type]) { el.addEventListener(type, dispatcher); el.__on[type] = true; }
  }
  function setHandler(el, type, fn) {
    if (typeof fn !== 'function') return;
    el.__h = el.__h || {};
    el.__h[type] = fn;
    listen(el, type);
  }
  const EVENTS = { onclick: 'click', onsubmit: 'submit', onpointerdown: 'pointerdown', onpointerup: 'pointerup',
    onpointermove: 'pointermove', onpointercancel: 'pointercancel', oninput: 'input', onkeydown: 'keydown' };

  const BOOL = new Set(['disabled', 'checked', 'hidden', 'required', 'readonly', 'novalidate', 'selected']);
  function applyAttr(el, name, value) {
    if (name.startsWith('hint-')) return;
    if (name === 'onchange') { setHandler(el, el.tagName === 'SELECT' ? 'change' : 'input', value); return; }
    if (EVENTS[name]) { setHandler(el, EVENTS[name], value); return; }
    if (name === 'value' && /^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName)) { el.__value = value == null ? '' : String(value); return; }
    if (BOOL.has(name)) { if (value === false || value === 'false' || value == null) return; el.setAttribute(name, ''); return; }
    if (value == null) return;
    if (typeof value === 'boolean') value = value ? 'true' : 'false';
    if (typeof value === 'function' || typeof value === 'object') return;
    el.setAttribute(name, String(value));
  }

  // ---------- rendering ----------
  function renderNodes(nodes, scope, ctx, out) {
    for (const n of nodes) renderNode(n, scope, ctx, out);
    return out;
  }

  function renderNode(n, scope, ctx, out) {
    if (n.nodeType === 3) {
      const t = n.nodeValue;
      out.push(document.createTextNode(t.indexOf('{{') < 0 ? t : evalAttr(t, scope) == null ? '' : String(evalAttr(t, scope))));
      return;
    }
    if (n.nodeType !== 1) return;
    const tag = n.localName;
    if (tag === 'template' && n.dataset.sc === 'if') {
      if (evalAttr(n.getAttribute('value'), scope)) renderNodes(n.content.childNodes, scope, ctx, out);
      return;
    }
    if (tag === 'template' && n.dataset.sc === 'for') {
      const list = evalAttr(n.getAttribute('list'), scope) || [];
      const as = n.getAttribute('as') || 'item';
      list.forEach((item, i) => renderNodes(n.content.childNodes, Object.assign(Object.create(scope), { [as]: item, $index: i }), ctx, out));
      return;
    }
    if (tag === 'dc-import') {
      const props = {};
      for (const a of n.attributes) {
        if (a.name === 'name' || a.name.startsWith('hint-')) continue;
        props[a.name.replace(/-([a-z])/g, (_, c) => c.toUpperCase())] = evalAttr(a.value, scope);
      }
      const name = n.getAttribute('name');
      ctx.count[name] = (ctx.count[name] || 0) + 1;
      out.push(renderComponent(name, props, ctx.key + '/' + name + ctx.count[name]));
      return;
    }
    if (tag === 'x-import') { out.push(renderShadcn(n, scope, ctx)); return; }
    const el = n.namespaceURI === 'http://www.w3.org/2000/svg'
      ? document.createElementNS(n.namespaceURI, tag) : document.createElement(tag);
    for (const a of n.attributes) applyAttr(el, a.name, a.value.indexOf('{{') < 0 && !EVENTS[a.name] && a.name !== 'onchange' ? a.value : evalAttr(a.value, scope));
    const kids = renderNodes(n.childNodes, scope, ctx, []);
    kids.forEach(k => el.appendChild(k));
    return out.push(el);
  }

  const CHECK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"></path></svg>';
  function renderShadcn(n, scope, ctx) {
    const kind = (n.getAttribute('component-from-global-scope') || '').replace('Shadcn.', '');
    const attrs = {};
    for (const a of n.attributes) attrs[a.name] = a.value.indexOf('{{') < 0 ? a.value : evalAttr(a.value, scope);
    let el;
    const skip = new Set(['component-from-global-scope', 'variant', 'size', 'class', 'on-click', 'on-change', 'on-checked-change', 'checked', 'value', 'type']);
    if (kind === 'Button') {
      el = document.createElement('button');
      el.setAttribute('type', attrs.type || 'button');
      const size = attrs.size === 'lg' ? ' sc-btn-lg' : attrs.size === 'sm' ? ' sc-btn-sm' : attrs.size === 'icon' ? ' sc-btn-icon' : '';
      el.className = 'sc-btn sc-btn-' + (attrs.variant || 'default') + size + (attrs.class ? ' ' + attrs.class : '');
      setHandler(el, 'click', attrs['on-click']);
      renderNodes(n.childNodes, scope, ctx, []).forEach(k => el.appendChild(k));
    } else if (kind === 'Input' || kind === 'Textarea') {
      el = document.createElement(kind === 'Input' ? 'input' : 'textarea');
      el.className = kind === 'Input' ? 'sc-input' : 'sc-textarea';
      if (kind === 'Input') el.setAttribute('type', attrs.type || 'text');
      el.__value = attrs.value == null ? '' : String(attrs.value);
      setHandler(el, 'input', attrs['on-change']);
    } else if (kind === 'Checkbox' || kind === 'Switch') {
      const on = attrs.checked === true || attrs.checked === 'true';
      el = document.createElement('button');
      el.setAttribute('type', 'button');
      el.setAttribute('role', kind === 'Checkbox' ? 'checkbox' : 'switch');
      el.setAttribute('aria-checked', on ? 'true' : 'false');
      el.setAttribute('data-state', on ? 'checked' : 'unchecked');
      el.className = kind === 'Checkbox' ? 'sc-checkbox' : 'sc-switch';
      el.innerHTML = kind === 'Checkbox' ? (on ? CHECK : '') : '<span class="sc-switch-thumb"></span>';
      const fn = attrs['on-checked-change'];
      setHandler(el, 'click', () => { if (typeof fn === 'function') fn(!on); });
    } else {
      el = document.createElement('div');
    }
    for (const k in attrs) if (!skip.has(k)) applyAttr(el, k, attrs[k]);
    return el;
  }

  function renderComponent(name, props, key) {
    const def = registry[name];
    let inst = instances[key];
    const merged = Object.assign({}, def.defaults, props);
    if (!inst) { inst = new def.Cls(merged); inst.props = merged; instances[key] = inst; inst.__new = true; }
    else inst.props = merged;
    mountedKeys.add(key);
    const vals = inst.renderVals();
    const out = renderNodes([def.root], vals, { key, count: {} }, []);
    return out[0];
  }

  // ---------- patching ----------
  function patchAttrs(old, nw) {
    for (const a of Array.from(old.attributes)) if (!nw.hasAttribute(a.name)) old.removeAttribute(a.name);
    for (const a of Array.from(nw.attributes)) {
      if (old.getAttribute(a.name) === a.value) continue;
      if (a.name === 'style') {
        // keep custom properties written by scripts (scroll progress) across renders
        const keep = [];
        for (let i = 0; i < old.style.length; i++) { const p = old.style[i]; if (p.startsWith('--')) keep.push([p, old.style.getPropertyValue(p)]); }
        old.setAttribute('style', a.value);
        keep.forEach(([p, v]) => { if (!old.style.getPropertyValue(p)) old.style.setProperty(p, v); });
      } else old.setAttribute(a.name, a.value);
    }
  }
  function syncValue(el, v) {
    if (v === undefined) return;
    if (el.value !== v) el.value = v;
  }
  function patch(old, nw) {
    if (old.nodeType === 3) { if (old.nodeValue !== nw.nodeValue) old.nodeValue = nw.nodeValue; return; }
    patchAttrs(old, nw);
    old.__h = nw.__h;
    if (nw.__h) Object.keys(nw.__h).forEach(t => listen(old, t));
    const oc = Array.from(old.childNodes), nc = Array.from(nw.childNodes);
    for (let i = 0; i < nc.length; i++) {
      const o = oc[i], c = nc[i];
      if (!o) { old.appendChild(c); fixValues(c); continue; }
      if (o.nodeType === c.nodeType && (o.nodeType === 3 || o.localName === c.localName)) patch(o, c);
      else { old.replaceChild(c, o); fixValues(c); }
    }
    for (let i = nc.length; i < oc.length; i++) old.removeChild(oc[i]);
    if (nw.__value !== undefined) syncValue(old, nw.__value);
  }
  function fixValues(node) {
    if (node.nodeType !== 1) return;
    if (node.__value !== undefined) node.value = node.__value;
    node.querySelectorAll('input,select,textarea').forEach(el => { if (el.__value !== undefined) el.value = el.__value; });
  }

  function draw() {
    queued = false;
    mountedKeys = new Set();
    const tree = renderComponent(rootName, rootProps, 'root');
    if (!mountEl.firstChild) { mountEl.appendChild(tree); fixValues(tree); }
    else patch(mountEl.firstChild, tree);
    Object.keys(instances).forEach(k => {
      const inst = instances[k];
      if (!mountedKeys.has(k)) { if (inst.componentWillUnmount) inst.componentWillUnmount(); delete instances[k]; return; }
      if (inst.__new) { inst.__new = false; if (inst.componentDidMount) setTimeout(() => inst.componentDidMount(), 0); }
    });
  }
  function schedule() { if (!queued && mountEl) { queued = true; requestAnimationFrame(draw); } }

  async function boot(opts) {
    const names = opts.components;
    const texts = await Promise.all(names.map(n => fetch(opts.base + n + '.dc.html').then(r => r.text())));
    names.forEach((n, i) => define(n, texts[i]));
    rootName = opts.root; rootProps = opts.props || {}; mountEl = opts.mount;
    draw();
  }

  window.TotallochaRuntime = { boot, define, DCLogic };
})();
