import { SaxesParser, type SaxesTagPlain } from 'saxes';
import { KnxprodError } from './knxprod.js';

/** Einfache XML-Baumdarstellung für Projekt- und Herstellerdateien der ETS (nur Elemente, kein Text) */

export const esc = (v: string) =>
  v
    // in XML nicht erlaubte Steuerzeichen entfernen
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/\r/g, '&#xD;')
    .replace(/\n/g, '&#xA;')
    .replace(/\t/g, '&#x9;');

export function attrs(a: Record<string, string | number | undefined | null>): string {
  return Object.entries(a)
    .filter(([, v]) => v !== undefined && v !== null && v !== '')
    .map(([k, v]) => ` ${k}="${esc(String(v))}"`)
    .join('');
}

export interface XNode {
  name: string;
  attrs: Record<string, string>;
  children: XNode[];
}

/** Kleine XML-Baumdarstellung für Hardware.xml/Catalog.xml (nur Elemente, kein Text) */
export function parseTree(bytes: Uint8Array): XNode {
  const root: XNode = { name: '#root', attrs: {}, children: [] };
  const stack: XNode[] = [root];
  const parser = new SaxesParser({ xmlns: false, position: false });
  parser.on('opentag', (t: SaxesTagPlain) => {
    const node: XNode = {
      name: t.name,
      attrs: t.attributes as Record<string, string>,
      children: [],
    };
    stack[stack.length - 1]!.children.push(node);
    if (!t.isSelfClosing) stack.push(node);
  });
  parser.on('closetag', (t) => {
    if (!t.isSelfClosing) stack.pop();
  });
  parser.on('error', () => {
    throw new KnxprodError('knxprod_invalid');
  });
  const text = new TextDecoder('utf-8').decode(bytes);
  parser.write(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text).close();
  return root;
}

export function writeTree(n: XNode, indent = ''): string {
  if (n.name === '#root') return n.children.map((c) => writeTree(c)).join('\n');
  const open = `${indent}<${n.name}${attrs(n.attrs)}`;
  if (!n.children.length) return `${open} />`;
  return `${open}>\n${n.children.map((c) => writeTree(c, `${indent}  `)).join('\n')}\n${indent}</${n.name}>`;
}

export const child = (n: XNode | undefined, name: string) =>
  n?.children.find((c) => c.name === name);
export const xmlDoc = (body: string) => `\uFEFF<?xml version="1.0" encoding="utf-8"?>\n${body}\n`;
