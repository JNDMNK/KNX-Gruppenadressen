import { describe, expect, it } from 'vitest';
import { buildCatalogCsv, parseCatalogCsv } from './catalog.js';
import { markdownToPlain, renderMarkdown } from './markdown.js';

describe('renderMarkdown', () => {
  it('formatiert Überschriften, Listen und Inline-Auszeichnung', () => {
    const html = renderMarkdown(
      '# Merkmale\n\n**8 Kanäle**, *16 A*\nmit `C-Last`\n\n- Handbedienung\n- Statusanzeige\n\n1. eins\n2. zwei\n\n---',
    );
    expect(html).toBe(
      '<h4>Merkmale</h4>' +
        '<p><strong>8 Kanäle</strong>, <em>16 A</em><br>mit <code>C-Last</code></p>' +
        '<ul><li>Handbedienung</li><li>Statusanzeige</li></ul>' +
        '<ol><li>eins</li><li>zwei</li></ol><hr>',
    );
  });

  it('escaped HTML und lässt nur sichere Links zu', () => {
    const html = renderMarkdown(
      '<script>alert(1)</script> [Datenblatt](https://example.com/a?b=1&c=2) [x](javascript:alert(1)) <img src=x onerror=1>',
    );
    expect(html).not.toContain('<script');
    expect(html).not.toContain('<img');
    expect(html).toContain('&lt;script&gt;');
    expect(html).toContain(
      '<a href="https://example.com/a?b=1&amp;c=2" target="_blank" rel="noopener noreferrer">Datenblatt</a>',
    );
    expect(html).not.toContain('href="javascript');
    expect(renderMarkdown('[x](https://a.de" onclick="y)')).not.toContain('onclick="');
  });

  it('formatiert nicht innerhalb von Code und lässt Sternchen in Wörtern stehen', () => {
    expect(renderMarkdown('`**a**` 2*3*4')).toBe('<p><code>**a**</code> 2*3*4</p>');
  });

  it('erzeugt Klartext für Vorschauzeilen', () => {
    expect(markdownToPlain('# Titel\n**fett** und *kursiv*\n- Punkt\n[Link](https://x.de)')).toBe(
      'Titel fett und kursiv • Punkt Link',
    );
  });
});

describe('Katalog-CSV mit formatierter Beschreibung', () => {
  it('übersteht Export und Import mit Zeilenumbrüchen, Semikolons und Anführungszeichen', () => {
    const description =
      '# Merkmale\n\n- **16 A**; C-Last\n- „Status“ "LED"\n\n[Datenblatt](https://x.de)';
    const csv = buildCatalogCsv([
      {
        manufacturer: 'Test',
        name: 'Aktor',
        article: 'A-1',
        type: 'switch',
        channels: 8,
        te: 4,
        busMa: 7.5,
        priceBuy: 1.5,
        priceList: 2,
        description,
      },
    ]);
    const { items, errors } = parseCatalogCsv(csv);
    expect(errors).toEqual([]);
    expect(items[0]!.data.description).toBe(description);
    expect(items[0]!.data.busMa).toBe(7.5);
  });
});
