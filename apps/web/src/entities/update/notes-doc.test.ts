import { describe, expect, it } from 'vitest';

import { notesDoc, notesFor } from './notes-doc.ts';

const BOTH = '## Українська\n- uk note\n\n## English\n- en note\n';

describe('notesFor: the notes in the device’s language', () => {
  it('takes the section of the language', () => {
    expect(notesFor(BOTH, 'uk')).toBe('- uk note');
    expect(notesFor(BOTH, 'en')).toBe('- en note');
  });

  it('shows the one section there is, and the whole body when there is none', () => {
    expect(notesFor('intro\n## English\n- only this', 'uk')).toBe('- only this');
    expect(notesFor('Just a line.\n\n- and a list', 'en')).toBe('Just a line.\n\n- and a list');
    expect(notesFor('', 'uk')).toBe('');
  });
});

describe('notesDoc: a safe subset, nothing that runs', () => {
  it('reads headings, lists, emphasis, code and https links', () => {
    const doc = notesDoc(
      '### Added\n- **Crop** with `Ctrl`\n- see [docs](https://example.com/a)\n\n1. first\n2. *second*',
    );
    expect(doc.map((block) => block.t)).toEqual(['heading', 'list', 'list']);
    expect(doc[1]).toMatchObject({
      t: 'list',
      ordered: false,
      items: [
        [{ t: 'p', children: [{ t: 'strong' }, { t: 'text' }, { t: 'code', text: 'Ctrl' }] }],
        [{ t: 'p', children: [{ t: 'text' }, { t: 'link', href: 'https://example.com/a' }] }],
      ],
    });
    expect(doc[2]).toMatchObject({ ordered: true });
  });

  it('keeps raw HTML and a link of another scheme as plain text', () => {
    const doc = notesDoc('<script>alert(1)</script> and [x](javascript:alert(1))');
    expect(doc).toEqual([
      {
        t: 'p',
        children: [{ t: 'text', text: '<script>alert(1)</script> and [x](javascript:alert(1))' }],
      },
    ]);
  });
});
