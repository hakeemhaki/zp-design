/* Zillion Parts static preview runtime.
   Renders the page template ({{ holes }}, <sc-for>, <sc-if>) from the page's logic class,
   keeps the DOM in place between updates so CSS transitions and form values survive. */
(function () {
  'use strict';
  var TABLE = { 'zt-table': 'table', 'zt-thead': 'thead', 'zt-tbody': 'tbody', 'zt-tr': 'tr', 'zt-td': 'td', 'zt-th': 'th' };
  var VOID = { area: 1, base: 1, br: 1, col: 1, embed: 1, hr: 1, img: 1, input: 1, link: 1, meta: 1, source: 1, track: 1, wbr: 1 };
  var HOLE = /\{\{\s*([^}]+?)\s*\}\}/g;
  var WHOLE = /^\s*\{\{\s*([^}]+?)\s*\}\}\s*$/;
  var EVENTS = { click: 'click', change: 'change', input: 'input', submit: 'submit', keydown: 'keydown', focus: 'focusin', blur: 'focusout' };
  var handlers = [];

  function lookup(ctx, path) {
    path = path.trim();
    if (path === 'true') return true;
    if (path === 'false') return false;
    if (path === 'null') return null;
    if (/^-?\d+(\.\d+)?$/.test(path)) return +path;
    if (/^'.*'$|^".*"$/.test(path)) return path.slice(1, -1);
    var v = ctx, parts = path.split('.');
    for (var i = 0; i < parts.length; i++) { if (v == null) return undefined; v = v[parts[i]]; }
    return v;
  }
  function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function interp(str, ctx) { return str.replace(HOLE, function (m, p) { var v = lookup(ctx, p); return v == null ? '' : String(v); }); }
  function kids(n, ctx) { var out = ''; for (var i = 0; i < n.childNodes.length; i++) out += node(n.childNodes[i], ctx); return out; }

  function node(n, ctx) {
    if (n.nodeType === 3) return esc(interp(n.nodeValue, ctx));
    if (n.nodeType !== 1) return '';
    var tag = n.tagName.toLowerCase(), m;
    if (tag === 'sc-for') {
      m = WHOLE.exec(n.getAttribute('list') || '');
      var list = m ? lookup(ctx, m[1]) : [], as = n.getAttribute('as') || 'item', out = '';
      (list || []).forEach(function (it, i) { var c = Object.create(ctx); c[as] = it; c.$index = i; out += kids(n, c); });
      return out;
    }
    if (tag === 'sc-if') { m = WHOLE.exec(n.getAttribute('value') || ''); return (m && lookup(ctx, m[1])) ? kids(n, ctx) : ''; }
    var real = TABLE[tag] || n.tagName, attrs = '';
    if (n.namespaceURI === 'http://www.w3.org/1999/xhtml') real = TABLE[tag] || tag;
    for (var i = 0; i < n.attributes.length; i++) {
      var name = n.attributes[i].name, val = n.attributes[i].value;
      if (name.indexOf('hint-') === 0) continue;
      m = WHOLE.exec(val);
      if (name.indexOf('on') === 0 && name.length > 2) {
        if (m) { var fn = lookup(ctx, m[1]); if (typeof fn === 'function') { handlers.push(fn); attrs += ' data-zp-' + name.slice(2) + '="' + (handlers.length - 1) + '"'; } }
        continue;
      }
      if (name === 'classname') name = 'class';
      if (name === 'htmlfor') name = 'for';
      if (m) {
        var v = lookup(ctx, m[1]);
        if (v === false || v == null) continue;
        attrs += v === true ? ' ' + name : ' ' + name + '="' + esc(v) + '"';
        continue;
      }
      attrs += ' ' + name + '="' + esc(interp(val, ctx)) + '"';
    }
    if (VOID[real]) return '<' + real + attrs + '>';
    return '<' + real + attrs + '>' + kids(n, ctx) + '</' + real + '>';
  }

  function patch(oldP, newP) {
    var o = Array.prototype.slice.call(oldP.childNodes), n = Array.prototype.slice.call(newP.childNodes);
    for (var i = 0; i < n.length; i++) {
      var a = o[i], b = n[i];
      if (!a) { oldP.appendChild(b); continue; }
      if (a.nodeType !== b.nodeType || (a.nodeType === 1 && a.tagName !== b.tagName)) { oldP.replaceChild(b, a); continue; }
      if (a.nodeType !== 1) { if (a.nodeValue !== b.nodeValue) a.nodeValue = b.nodeValue; continue; }
      var k, at;
      for (k = a.attributes.length - 1; k >= 0; k--) { at = a.attributes[k]; if (!b.hasAttribute(at.name)) a.removeAttribute(at.name); }
      for (k = 0; k < b.attributes.length; k++) { at = b.attributes[k]; if (a.getAttribute(at.name) !== at.value) a.setAttribute(at.name, at.value); }
      if (a.tagName === 'INPUT' && (a.type === 'checkbox' || a.type === 'radio')) a.checked = b.hasAttribute('checked');
      patch(a, b);
    }
    for (var j = o.length - 1; j >= n.length; j--) oldP.removeChild(o[j]);
  }

  window.DCLogic = function DCLogic(props) { this.props = props || {}; this.state = {}; };
  window.DCLogic.prototype.setState = function (p) {
    Object.assign(this.state, typeof p === 'function' ? p(this.state, this.props) : p);
    schedule(this);
  };
  window.DCLogic.prototype.forceUpdate = function () { schedule(this); };
  function schedule(inst) {
    if (inst.__pending || !inst.__render) return;
    inst.__pending = true;
    Promise.resolve().then(function () { inst.__pending = false; inst.__render(); });
  }

  function mount() {
    var root = document.getElementById('zp-root');
    var tplSrc = document.getElementById('zp-template').textContent;
    var tpl = new DOMParser().parseFromString('<!doctype html><body>' + tplSrc + '</body>', 'text/html').body;
    var Comp = new Function(document.getElementById('zp-logic').textContent + '\n;return Component;')();
    var inst = new Comp({});
    inst.state = inst.state || {};
    inst.__render = function () {
      handlers = [];
      var html = kids(tpl, inst.renderVals());
      var tmp = document.createElement('div');
      tmp.innerHTML = html;
      patch(root, tmp);
    };
    Object.keys(EVENTS).forEach(function (ev) {
      root.addEventListener(EVENTS[ev], function (e) {
        var el = e.target.closest ? e.target.closest('[data-zp-' + ev + ']') : null;
        if (!el || !root.contains(el)) return;
        var fn = handlers[+el.getAttribute('data-zp-' + ev)];
        if (fn) fn(e);
      });
    });
    inst.__render();
    if (typeof inst.componentDidMount === 'function') inst.componentDidMount();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount); else mount();
})();
