/**
 * Kleiner, sicherer Markdown-Renderer für Beschreibungstexte.
 *
 * Unterstützt: Überschriften (#, ##, ###), **fett**, *kursiv*, `Code`,
 * Aufzählungen (- / *), nummerierte Listen (1.), Trennlinie (---),
 * Links [Text](https://…) sowie Absätze und Zeilenumbrüche.
 * Jeder Text wird zuerst HTML-escaped; es entsteht nur das obige Markup.
 */

const escapeHtml = (s: string) =>
  s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const SAFE_URL = /^(https?:\/\/|mailto:)[^\s]+$/i;

function inlineText(s: string): string {
  let out = escapeHtml(s);
  out = out.replace(/\[([^\]\n]+)\]\(([^)\s]+)\)/g, (m, label: string, url: string) => {
    const raw = url.replace(/&amp;/g, '&');
    if (!SAFE_URL.test(raw)) return m;
    return `<a href="${url}" target="_blank" rel="noopener noreferrer">${label}</a>`;
  });
  out = out.replace(/\*\*(?=\S)([^*]*?\S)\*\*/g, '<strong>$1</strong>');
  out = out.replace(/__(?=\S)([^_]*?\S)__/g, '<strong>$1</strong>');
  out = out.replace(/(^|[^*\w])\*(?=\S)([^*]*?\S)\*(?!\w)/g, '$1<em>$2</em>');
  out = out.replace(/(^|[^_\w])_(?=\S)([^_]*?\S)_(?!\w)/g, '$1<em>$2</em>');
  return out;
}

/** Inline-Formatierung; `Code` bleibt unformatiert */
function inline(s: string): string {
  return s
    .split(/(`[^`\n]+`)/g)
    .map((part) =>
      part.length > 2 && part.startsWith('`') && part.endsWith('`')
        ? `<code>${escapeHtml(part.slice(1, -1))}</code>`
        : inlineText(part),
    )
    .join('');
}

export function renderMarkdown(src: string): string {
  const lines = src.replace(/\r\n?/g, '\n').split('\n');
  const out: string[] = [];
  let para: string[] = [];
  let list: { tag: 'ul' | 'ol'; items: string[] } | null = null;

  const flushPara = () => {
    if (para.length) out.push(`<p>${para.map(inline).join('<br>')}</p>`);
    para = [];
  };
  const flushList = () => {
    if (list) {
      out.push(
        `<${list.tag}>${list.items.map((i) => `<li>${inline(i)}</li>`).join('')}</${list.tag}>`,
      );
    }
    list = null;
  };

  for (const rawLine of lines) {
    const line = rawLine.trimEnd();
    const trimmed = line.trim();
    if (!trimmed) {
      flushPara();
      flushList();
      continue;
    }
    const h = /^(#{1,3})\s+(.*)$/.exec(trimmed);
    if (h) {
      flushPara();
      flushList();
      const level = h[1]!.length + 3; // # → h4, ## → h5, ### → h6
      out.push(`<h${level}>${inline(h[2]!)}</h${level}>`);
      continue;
    }
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      flushPara();
      flushList();
      out.push('<hr>');
      continue;
    }
    const ul = /^[-*•]\s+(.*)$/.exec(trimmed);
    const ol = /^\d{1,3}[.)]\s+(.*)$/.exec(trimmed);
    if (ul || ol) {
      flushPara();
      const tag = ul ? 'ul' : 'ol';
      if (list && list.tag !== tag) flushList();
      list ??= { tag, items: [] };
      list.items.push((ul ?? ol)![1]!);
      continue;
    }
    if (list && /^\s{2,}/.test(rawLine)) {
      // eingerückte Fortsetzung des letzten Listenpunkts
      list.items[list.items.length - 1] += ' ' + trimmed;
      continue;
    }
    flushList();
    para.push(trimmed);
  }
  flushPara();
  flushList();
  return out.join('');
}

/** Formatierung entfernen, z. B. für Vorschauzeilen und Suche */
export function markdownToPlain(src: string): string {
  return src
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((l) =>
      l
        .trim()
        .replace(/^#{1,3}\s+/, '')
        .replace(/^[-*•]\s+/, '• ')
        .replace(/^(-{3,}|\*{3,}|_{3,})$/, ''),
    )
    .filter(Boolean)
    .join(' ')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/\*\*|__|`/g, '')
    .replace(/(^|\W)[*_](\S[^*_]*?)[*_](?=\W|$)/g, '$1$2');
}
