import { SaxesParser, type SaxesTagPlain } from 'saxes';
import { KnxprodError } from './knxprod.js';

export interface XNode {
  name: string;
  attrs: Record<string, string>;
  children: XNode[];
}

/** Kleine XML-Baumdarstellung für Projekt- und Herstellerdateien der ETS (nur Elemente, kein Text) */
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

export const child = (n: XNode | undefined, name: string) =>
  n?.children.find((c) => c.name === name);
