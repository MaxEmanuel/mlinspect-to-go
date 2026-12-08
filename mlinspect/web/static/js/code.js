// Read-only Python view with line numbers and operator markers, and the SQL highlighting of the generated code.
const KEYWORDS = new Set(['import', 'from', 'as', 'def', 'class', 'return', 'if', 'else', 'elif', 'for', 'in',
  'while', 'and', 'or', 'not', 'is', 'None', 'True', 'False', 'with', 'try', 'except', 'lambda', 'print']);
const esc = (s) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));

export function highlightPython(line) {
  const re = /("""[^]*?"""|'''[^]*?'''|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|#.*$|\b\d+(?:\.\d+)?\b|\b[A-Za-z_]\w*\b)/g;
  let out = '';
  let last = 0;
  for (const m of line.matchAll(re)) {
    out += esc(line.slice(last, m.index));
    const tok = m[0];
    if (tok.startsWith('#')) out += `<span class="tok-comment">${esc(tok)}</span>`;
    else if (/^["']/.test(tok)) out += `<span class="tok-string">${esc(tok)}</span>`;
    else if (/^\d/.test(tok)) out += `<span class="tok-number">${esc(tok)}</span>`;
    else if (KEYWORDS.has(tok)) out += `<span class="tok-keyword">${esc(tok)}</span>`;
    else if (line[m.index + tok.length] === '(') out += `<span class="tok-call">${esc(tok)}</span>`;
    else out += esc(tok);
    last = m.index + tok.length;
  }
  return out + esc(line.slice(last));
}

const SQL_KEYWORDS = new Set(`SELECT FROM WHERE AND OR NOT AS ON JOIN INNER LEFT RIGHT OUTER FULL CROSS NATURAL USING
  GROUP BY ORDER HAVING LIMIT OFFSET UNION INTERSECT EXCEPT ALL DISTINCT CASE WHEN THEN ELSE END IS NULL IN LIKE ILIKE
  BETWEEN EXISTS CREATE VIEW TABLE MATERIALIZED REPLACE DROP IF CASCADE INSERT INTO VALUES COPY WITH RECURSIVE DEFAULT
  PRIMARY KEY SEQUENCE START OVER PARTITION ASC DESC TRUE FALSE CAST INTEGER INT BIGINT SMALLINT FLOAT REAL DOUBLE
  PRECISION DECIMAL NUMERIC VARCHAR TEXT BOOLEAN DATE TIMESTAMP DELIMITER HEADER FORMAT CSV NULLS FIRST LAST SERIAL
  MACRO FILTER WINDOW ROWS SET ALTER ADD COLUMN`.split(/\s+/));

/** SQL highlighting (multi-line text): keywords, functions, strings, numbers, comments. */
export function highlightSql(text) {
  const re = /(--.*$|'(?:''|[^'])*'|"(?:""|[^"])*"|\b\d+(?:\.\d+)?\b|\b[A-Za-z_]\w*\b)/gm;
  let out = '';
  let last = 0;
  for (const m of text.matchAll(re)) {
    out += esc(text.slice(last, m.index));
    const tok = m[0];
    if (tok.startsWith('--')) out += `<span class="tok-comment">${esc(tok)}</span>`;
    else if (tok.startsWith("'")) out += `<span class="tok-string">${esc(tok)}</span>`;
    else if (tok.startsWith('"')) out += `<span class="tok-ident">${esc(tok)}</span>`;
    else if (/^\d/.test(tok)) out += `<span class="tok-number">${esc(tok)}</span>`;
    else if (SQL_KEYWORDS.has(tok.toUpperCase())) out += `<span class="tok-keyword">${esc(tok)}</span>`;
    else if (/^\s*\(/.test(text.slice(m.index + tok.length))) out += `<span class="tok-call">${esc(tok)}</span>`;
    else if (/_ctid$/.test(tok)) out += `<span class="tok-lineage" title="tracking column (lineage)">${esc(tok)}</span>`;
    else out += esc(tok);
    last = m.index + tok.length;
  }
  return out + esc(text.slice(last));
}

export class CodeView {
  constructor(root, { onSelectLine }) {
    this.root = root;
    this.onSelectLine = onSelectLine;
    this.code = '';
    this.markers = new Map(); // line -> {ops:[...], flagged}
    this.selected = null;
  }

  setCode(code) {
    this.code = code.replace(/\s+$/, '');
    this.render();
  }

  setMarkers(markers) {
    this.markers = markers;
    this.render();
  }

  select(line) {
    this.selected = line;
    for (const row of this.root.querySelectorAll('.code-line')) {
      row.classList.toggle('selected', Number(row.dataset.line) === line);
    }
    const row = this.root.querySelector(`.code-line[data-line="${line}"]`);
    if (row) { // scroll only the code panel, never the page
      const top = row.offsetTop - this.root.offsetTop;
      if (top < this.root.scrollTop || top > this.root.scrollTop + this.root.clientHeight - row.offsetHeight) {
        this.root.scrollTop = Math.max(top - this.root.clientHeight / 3, 0);
      }
    }
  }

  render() {
    const lines = this.code.split('\n');
    const html = lines.map((l, i) => {
      const n = i + 1;
      const mk = this.markers.get(n);
      const cls = ['code-line'];
      if (mk) cls.push('has-op');
      if (mk && mk.flagged) cls.push('flagged');
      if (this.selected === n) cls.push('selected');
      const badge = mk ? `<span class="op-badge" title="${mk.ops.join(', ')}">${mk.flagged ? '⚠ ' : ''}${mk.ops[0]}${mk.ops.length > 1 ? ` +${mk.ops.length - 1}` : ''}</span>` : '';
      return `<div class="${cls.join(' ')}" data-line="${n}"><span class="ln">${n}</span><span class="src">${highlightPython(l) || ' '}</span>${badge}</div>`;
    }).join('');
    this.root.innerHTML = html;
    for (const row of this.root.querySelectorAll('.code-line.has-op')) {
      row.addEventListener('click', () => this.onSelectLine(Number(row.dataset.line)));
    }
  }
}
